// Package osimweapon is optimized-sim's beta weapon: a weapon whose base ATK and secondary stat
// come from content registered at runtime (the Workshop's weapons that are not in the game or the
// engine yet), so they can be simulated without code.
//
// gcsim weapon keys are a compile-time enum, so one key per weapon type is reserved for this
// module (keys.OsimWeaponSword … keys.OsimWeaponCatalyst, written osimweaponsword …
// osimweaponcatalyst in configs). pkg/osim validates the content's `weapons` list and calls
// Install with one Entry per wielder (gcsim character key) before the config is parsed. A
// character that wields a reserved key gets the stats of the entry registered for it. Unregistered
// wielders get no stats, unless Strict is set (the WASM and CLI builds set it), in which case
// using a reserved key without an entry is an error.
//
// The weapon's passive is not handled here: the app expands it into ordinary osim_buff buffs per
// wielder. The config's lvl= and refine= are ignored (the entry holds the level 90 values).
package osimweapon

import (
	"fmt"
	"sort"
	"strings"
	"sync"

	"github.com/genshinsim/gcsim/pkg/catalog"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/model"
	"github.com/genshinsim/gcsim/pkg/shortcut"
)

// Keys lists the reserved weapon keys in weapon type order (Types).
var Keys = []keys.Weapon{
	keys.OsimWeaponSword,
	keys.OsimWeaponClaymore,
	keys.OsimWeaponPolearm,
	keys.OsimWeaponBow,
	keys.OsimWeaponCatalyst,
}

// Types are the GO WeaponTypeKeys of Keys, in the same order.
var Types = []string{"sword", "claymore", "polearm", "bow", "catalyst"}

var classes = []model.WeaponType{
	model.WeaponType_WEAPON_SWORD_ONE_HAND,
	model.WeaponType_WEAPON_CLAYMORE,
	model.WeaponType_WEAPON_POLE,
	model.WeaponType_WEAPON_BOW,
	model.WeaponType_WEAPON_CATALYST,
}

// Entry is the beta weapon one character wields.
type Entry struct {
	ID   string // Workshop id (diagnostics only)
	Name string
	// Key is the reserved key of the weapon's type; the config must use this key for the wielder.
	Key keys.Weapon
	// BaseATK is the weapon's level 90 base ATK. It goes into the character's base ATK, so ATK%
	// scales it like a real weapon's.
	BaseATK float64
	// Sub is the secondary stat (NoStat for none), SubValue its level 90 value in gcsim units
	// (0.25 = 25%).
	Sub      attributes.Stat
	SubValue float64
}

var (
	mu      sync.RWMutex
	entries = map[keys.Char]*Entry{}

	// Strict makes a reserved key without a registered entry an error instead of a weapon without
	// stats. The WASM and CLI builds set it; Go tests leave it off so gcsim's own tests could run
	// the reserved keys.
	Strict bool
)

func init() {
	for i, k := range Keys {
		// registered in a loop (not keys.X literals): packages/keymap/scripts/generate.mjs lists
		// literal registrations as real weapons
		core.RegisterWeaponFunc(k, NewWeapon)
		shortcut.WeaponNameToKey[k.String()] = k
		// BaseStats must be non-nil (character.WeaponBaseStat reads it); with no base props and no
		// promotion data the catalog weapon adds zeros at every level.
		catalog.WeaponMap[k] = &model.WeaponData{
			Key:         k.String(),
			Rarity:      5,
			WeaponClass: classes[i],
			BaseStats:   &model.WeaponStatsData{},
		}
	}
}

// KeyOf returns the reserved key of a GO WeaponTypeKey (sword claymore polearm bow catalyst).
func KeyOf(weaponType string) (keys.Weapon, bool) {
	t := strings.ToLower(strings.TrimSpace(weaponType))
	for i, v := range Types {
		if v == t {
			return Keys[i], true
		}
	}
	return keys.NoWeapon, false
}

// TypeOf returns the GO WeaponTypeKey of a reserved key, or "".
func TypeOf(k keys.Weapon) string {
	for i, v := range Keys {
		if v == k {
			return Types[i]
		}
	}
	return ""
}

// IsReserved reports whether k is one of the reserved beta weapon keys.
func IsReserved(k keys.Weapon) bool { return TypeOf(k) != "" }

// Install replaces every entry at once (character → its beta weapon).
func Install(es map[keys.Char]*Entry) {
	next := make(map[keys.Char]*Entry, len(es))
	for k, e := range es {
		if e != nil {
			next[k] = e
		}
	}
	mu.Lock()
	defer mu.Unlock()
	entries = next
}

// Reset removes every entry.
func Reset() {
	mu.Lock()
	defer mu.Unlock()
	entries = map[keys.Char]*Entry{}
}

// Info lists the gcsim keys of the characters with a registered beta weapon, sorted.
func Info() []string {
	mu.RLock()
	defer mu.RUnlock()
	out := make([]string, 0, len(entries))
	for k := range entries {
		out = append(out, k.String())
	}
	sort.Strings(out)
	return out
}

// Registered returns the entry registered for a character, or nil.
func Registered(k keys.Char) *Entry {
	mu.RLock()
	defer mu.RUnlock()
	return entries[k]
}

type weapon struct {
	Index int
}

func (w *weapon) SetIndex(idx int) { w.Index = idx }
func (w *weapon) Init() error      { return nil }

// NewWeapon is the weapon func of every reserved key.
//
// The stats go straight into char.BaseStats here, which is exact:
//   - character.New copied the config's stats (p.Stats, the `add stats` lines) into BaseStats;
//     it is a copy, so the parsed config (and character_details.stats) stay untouched;
//   - core.AddChar calls the weapon func before Player.InitializeTeam, whose UpdateBaseStats adds
//     the character's own base stats and the catalog weapon's (zeros for the reserved keys) on top.
//
// So the base ATK ends up in attributes.BaseATK exactly like a real weapon's (ATK% scales it). The
// float additions happen in a different order than for a real weapon (ours before the character's
// base instead of after it); with nothing else in BaseATK (the usual case: `add stats` has no base
// ATK key) both orders are (0 + w) + c = c + w, bit-identical, and the substat is added right
// after the config's stats, like an `add stats` line placed after the others (pkg/osim tests prove
// both). The config's lvl= and refine= are ignored: the entry holds the level 90 values.
func NewWeapon(c *core.Core, char *character.CharWrapper, p info.WeaponProfile) (info.Weapon, error) {
	w := &weapon{}
	e := Registered(char.Base.Key)
	if e == nil {
		if Strict {
			return nil, fmt.Errorf("%v: no beta weapon registered for %v (registerCustomContent weapons)", p.Key, char.Base.Key)
		}
		return w, nil
	}
	if e.Key != p.Key {
		return nil, fmt.Errorf("%v wields %v but the beta weapon registered for %v is a %v (%v)", char.Base.Key, p.Key, char.Base.Key, TypeOf(e.Key), e.Key)
	}
	char.BaseStats[attributes.BaseATK] += e.BaseATK
	if e.Sub != attributes.NoStat {
		char.BaseStats[e.Sub] += e.SubValue
	}
	if c != nil && c.Log != nil {
		ev := c.Log.NewEvent("osim beta weapon", glog.LogWeaponEvent, char.Index()).
			Write("id", e.ID).
			Write("name", e.Name).
			Write("key", e.Key.String()).
			Write("base_atk", e.BaseATK)
		if e.Sub != attributes.NoStat {
			ev.Write("substat", e.Sub.String()).Write("substat_value", e.SubValue)
		}
	}
	return w, nil
}
