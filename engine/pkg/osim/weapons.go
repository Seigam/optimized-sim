package osim

import (
	"fmt"
	"strings"

	"github.com/genshinsim/gcsim/internal/characters/osimgeneric"
	"github.com/genshinsim/gcsim/internal/weapons/osimweapon"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/keys"
)

// Weapon is a beta weapon wielded by one character (engine/OSIM.md §5.6). The character runs it
// with the reserved key of its type (osimweaponsword …); the weapon's base ATK and secondary stat
// are added to the character's base stats. The passive is not part of it: the app sends it as
// osim_buff buffs per wielder.
type Weapon struct {
	// Character is resolved like other character references (GO key, gcsim key or alias,
	// osimcustomN, a custom character id of the same document); not "self".
	Character string `json:"character"`
	ID        string `json:"id,omitempty"`
	Name      string `json:"name,omitempty"`
	// WeaponType is a GO WeaponTypeKey: sword claymore polearm bow catalyst.
	WeaponType string `json:"weaponType"`
	// BaseAtk is the level 90 base ATK (> 0, at most maxWeaponBaseAtk).
	BaseAtk float64 `json:"baseAtk"`
	// Substat is the level 90 secondary stat: a plain GO stat key and its value in GO units
	// (critRate_ 25 = 25%); nil for none.
	Substat *StatPair `json:"substat,omitempty"`
}

const (
	maxWeaponBaseAtk = 10000
	// limits of a substat value in GO units: percent keys (ending in "_") and flat keys
	maxSubstatPercent = 1000
	maxSubstatFlat    = 100000
)

// compileWeapons validates the weapons of a document. custom maps the document's custom
// character ids to their reserved keys. Problems are returned as items (kind "weapon").
func compileWeapons(list []Weapon, custom map[string]keys.Char) (map[keys.Char]*osimweapon.Entry, []ItemError) {
	out := map[keys.Char]*osimweapon.Entry{}
	owner := map[keys.Char]string{} // character key → the reference that claimed it
	var items []ItemError
	for i := range list {
		in := &list[i]
		raw := strings.TrimSpace(in.Character)
		id := strings.TrimSpace(in.ID)
		if id == "" {
			id = raw
		}
		var errs []string
		fail := func(format string, a ...any) { errs = append(errs, fmt.Sprintf(format, a...)) }

		var chars []keys.Char
		if raw == "" {
			fail("missing character")
		} else {
			ref, err := resolveCharRef(raw, custom)
			switch {
			case err != nil:
				fail("%v", err)
			case ref.self:
				fail(`"self" is not a character here`)
			default:
				for _, k := range ref.keys {
					if _, ok := core.NewCharFuncMap[k]; !ok && !osimgeneric.IsCustom(k) {
						fail("character %v is not implemented by the engine", k)
						continue
					}
					if prev, dup := owner[k]; dup {
						fail("%v already has a beta weapon (from %q)", k, prev)
						continue
					}
					chars = append(chars, k)
				}
			}
		}

		e := &osimweapon.Entry{ID: strings.TrimSpace(in.ID), Name: in.Name, Sub: attributes.NoStat}
		if k, ok := osimweapon.KeyOf(in.WeaponType); ok {
			e.Key = k
		} else {
			fail("unknown weaponType %q (sword, claymore, polearm, bow or catalyst)", in.WeaponType)
		}
		if !finite(in.BaseAtk) || in.BaseAtk <= 0 || in.BaseAtk > maxWeaponBaseAtk {
			fail("baseAtk must be a finite number > 0 and <= %v, got %v", maxWeaponBaseAtk, in.BaseAtk)
		} else {
			e.BaseATK = in.BaseAtk
		}
		if sp := in.Substat; sp != nil {
			key := strings.TrimSpace(sp.Key)
			s, v, ok := PlainStat(key, sp.Value)
			limit := float64(maxSubstatFlat)
			if strings.HasSuffix(key, "_") {
				limit = maxSubstatPercent
			}
			switch {
			case !ok:
				fail("substat: unknown stat key %q", sp.Key)
			case !finite(sp.Value) || sp.Value < 0 || sp.Value > limit:
				fail("substat: value must be a finite number >= 0 and <= %v, got %v", limit, sp.Value)
			default:
				e.Sub, e.SubValue = s, v
			}
		}

		// claim the characters even when the item is invalid, so a second entry for the same
		// character is reported too
		for _, k := range chars {
			owner[k] = raw
		}
		if len(errs) > 0 {
			items = append(items, ItemError{Kind: "weapon", ID: id, Message: strings.Join(errs, "; ")})
			continue
		}
		for _, k := range chars {
			out[k] = e
		}
	}
	return out, items
}

// betaWeaponKeys lists the reserved beta weapon keys in type order.
func betaWeaponKeys() []string {
	out := make([]string, 0, len(osimweapon.Keys))
	for _, k := range osimweapon.Keys {
		out = append(out, k.String())
	}
	return out
}
