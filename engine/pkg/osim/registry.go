package osim

import (
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"sync"

	"github.com/genshinsim/gcsim/internal/characters/osimgeneric"
	"github.com/genshinsim/gcsim/internal/weapons/osimweapon"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/gcs/eval"
	"github.com/genshinsim/gcsim/pkg/osim/tables"
)

// registry is the registered content. It is replaced as a whole by Register.
type registry struct {
	buffs       map[string]*buff
	custom      map[string]keys.Char // custom character id → reserved key
	chars       map[int]string       // slot → custom character id
	corrections map[keys.Char]*correction
	weapons     map[keys.Char]*osimweapon.Entry // wielder → beta weapon
}

func newRegistry() *registry {
	return &registry{
		buffs:       map[string]*buff{},
		custom:      map[string]keys.Char{},
		chars:       map[int]string{},
		corrections: map[keys.Char]*correction{},
		weapons:     map[keys.Char]*osimweapon.Entry{},
	}
}

var (
	regMu sync.RWMutex
	reg   = newRegistry()
)

func current() *registry {
	regMu.RLock()
	defer regMu.RUnlock()
	return reg
}

func init() {
	eval.RegisterExtSysFunc("osim_buff", osimBuffFunc)
	osimgeneric.ApplyPassiveBuff = func(c *core.Core, buffID string, owner int) error {
		_, err := Attach(c, buffID, "", owner)
		return err
	}
}

// osim_buff(id) or osim_buff(id, target): attaches a registered buff to this run.
// Returns 1 if attached, 0 if it already was.
func osimBuffFunc(c *core.Core, args []any) (any, error) {
	if len(args) < 1 || len(args) > 2 {
		return nil, fmt.Errorf("expected osim_buff(id) or osim_buff(id, target), got %v arguments", len(args))
	}
	id, ok := args[0].(string)
	if !ok {
		return nil, errors.New("first argument must be the buff id (a string)")
	}
	target := ""
	if len(args) == 2 {
		t, ok := args[1].(string)
		if !ok {
			return nil, errors.New("second argument must be a string: team, all, active, enemy or a character name")
		}
		target = t
	}
	added, err := Attach(c, id, target, -1)
	if err != nil {
		return nil, err
	}
	return added, nil
}

// ItemError is a problem with one content item.
type ItemError struct {
	Kind    string `json:"kind"` // buff | character | correction | weapon | content
	ID      string `json:"id,omitempty"`
	Message string `json:"message"`
}

// ContentError lists every invalid item; nothing was registered.
type ContentError struct {
	Items []ItemError
}

func (e *ContentError) Error() string {
	parts := make([]string, 0, len(e.Items))
	for _, it := range e.Items {
		if it.ID != "" {
			parts = append(parts, fmt.Sprintf("%v %q: %v", it.Kind, it.ID, it.Message))
		} else {
			parts = append(parts, fmt.Sprintf("%v: %v", it.Kind, it.Message))
		}
	}
	return "invalid custom content: " + strings.Join(parts, "; ")
}

// RegisterJSON parses and registers custom content (see Content). The previous content is
// replaced as a whole; on error nothing changes. An empty document clears everything.
func RegisterJSON(data []byte) error {
	c, err := ParseContent(data)
	if err != nil {
		return &ContentError{Items: []ItemError{{Kind: "content", Message: err.Error()}}}
	}
	return Register(c)
}

// Register registers custom content, replacing the previous content. On error nothing changes.
func Register(c *Content) error {
	var items []ItemError
	next := newRegistry()

	// custom character ids first: buffs may reference them
	for i := range c.Characters {
		ch := &c.Characters[i]
		if ch.Slot < 1 || ch.Slot > osimgeneric.Slots {
			items = append(items, ItemError{Kind: "character", ID: ch.ID, Message: fmt.Sprintf("slot must be 1-%v, got %v", osimgeneric.Slots, ch.Slot)})
			continue
		}
		if prev, dup := next.chars[ch.Slot]; dup {
			items = append(items, ItemError{Kind: "character", ID: ch.ID, Message: fmt.Sprintf("slot %v is already used by %q", ch.Slot, prev)})
			continue
		}
		k := osimgeneric.Keys[ch.Slot-1]
		next.chars[ch.Slot] = ch.ID
		if ch.ID != "" {
			next.custom[ch.ID] = k
			if n := normalizeName(ch.ID); n != "" {
				if _, taken := next.custom[n]; !taken {
					next.custom[n] = k
				}
			}
		}
	}

	seen := map[string]bool{}
	add := func(list []Buff, enemy bool) {
		for i := range list {
			b := &list[i]
			if b.ID == "" {
				items = append(items, ItemError{Kind: "buff", Message: "missing id"})
				continue
			}
			dup := seen[b.ID]
			seen[b.ID] = true
			if dup {
				items = append(items, ItemError{Kind: "buff", ID: b.ID, Message: "duplicate id"})
				continue
			}
			cb, err := compileBuff(b, enemy, next.custom)
			if err != nil {
				items = append(items, ItemError{Kind: "buff", ID: b.ID, Message: err.Error()})
				continue
			}
			next.buffs[b.ID] = cb
		}
	}
	add(c.Buffs, false)
	add(c.Debuffs, true)

	type prepared struct {
		slot int
		def  *osimgeneric.Definition
	}
	var defs []prepared
	for i := range c.Characters {
		ch := &c.Characters[i]
		if ch.Slot < 1 || ch.Slot > osimgeneric.Slots || next.chars[ch.Slot] != ch.ID {
			continue
		}
		def, err := convertCharacter(ch, next)
		if err != nil {
			items = append(items, ItemError{Kind: "character", ID: ch.ID, Message: err.Error()})
			continue
		}
		defs = append(defs, prepared{slot: ch.Slot, def: def})
	}

	// resolve (template frames, catalog data) before touching anything
	resolved := map[int]*osimgeneric.Resolved{}
	for _, p := range defs {
		r, err := osimgeneric.Resolve(p.def)
		if err != nil {
			items = append(items, ItemError{Kind: "character", ID: p.def.ID, Message: err.Error()})
			continue
		}
		resolved[p.slot] = r
	}

	corrs, citems := compileCorrections(c.Corrections)
	items = append(items, citems...)

	weapons, witems := compileWeapons(c.Weapons, next.custom)
	items = append(items, witems...)

	if len(items) > 0 {
		return &ContentError{Items: items}
	}
	next.corrections = corrs
	next.weapons = weapons

	regMu.Lock()
	defer regMu.Unlock()
	osimgeneric.Install(resolved)
	osimweapon.Install(next.weapons)
	tables.ResetAll()
	applyTables(next.corrections)
	reg = next
	return nil
}

// Reset clears all registered content (talent tables go back to their built-in values).
func Reset() {
	regMu.Lock()
	defer regMu.Unlock()
	osimgeneric.Reset()
	osimweapon.Reset()
	tables.ResetAll()
	reg = newRegistry()
}

// Info describes the extension and what is registered.
type Info struct {
	Version   string                 `json:"version"`
	Builtins  []string               `json:"builtins"`
	Buffs     []string               `json:"buffs"`
	Slots     []osimgeneric.SlotInfo `json:"slots"`
	StatKeys  []string               `json:"statKeys"`
	Reactions []string               `json:"reactions"`
	// Corrections: the engine accepts Content.Corrections (§5.5).
	Corrections bool `json:"corrections"`
	// Correctable: gcsim keys of every character a correction can name.
	Correctable []string `json:"correctable"`
	// Corrected: gcsim keys with a registered correction.
	Corrected []string `json:"corrected"`
	// Weapons: the engine accepts Content.Weapons (beta weapons, §5.6; since 0.4.0).
	Weapons bool `json:"weapons"`
	// WeaponKeys: the reserved beta weapon keys, in type order (sword claymore polearm bow catalyst).
	WeaponKeys []string `json:"weaponKeys"`
	// BetaWeapons: gcsim keys of the characters with a registered beta weapon, sorted.
	BetaWeapons []string `json:"betaWeapons"`
	// BetaKits: gcsim key → { label } of every character with a beta kit (since 0.6.0; a
	// correction's betaKit or +params=[beta=1] selects it).
	BetaKits map[string]BetaKitInfo `json:"betaKits"`
	// BetaKitsOn: gcsim keys the registered content switches to the beta kit (corrections with
	// betaKit: true), sorted (since 0.6.0).
	BetaKitsOn []string `json:"betaKitsOn"`
	// EnergyRun: the engine has the energy run (WASM export osimEnergySeeded, since 0.7.0).
	EnergyRun bool `json:"energyRun"`
}

func GetInfo() Info {
	r := current()
	out := Info{
		Version:     Version,
		Builtins:    eval.ExtSysFuncNames(),
		Slots:       osimgeneric.Info(),
		StatKeys:    StatKeys(),
		Corrections: true,
		Correctable: correctableKeys(),
		Corrected:   []string{},
		Weapons:     true,
		WeaponKeys:  betaWeaponKeys(),
		BetaWeapons: osimweapon.Info(),
		BetaKits:    betaKits(),
		BetaKitsOn:  []string{},
		EnergyRun:   true,
	}
	for k, corr := range r.corrections {
		out.Corrected = append(out.Corrected, k.String())
		if corr.betaKit {
			out.BetaKitsOn = append(out.BetaKitsOn, k.String())
		}
	}
	sort.Strings(out.Corrected)
	sort.Strings(out.BetaKitsOn)
	for id := range r.buffs {
		out.Buffs = append(out.Buffs, id)
	}
	sort.Strings(out.Buffs)
	for k := range reactionEvents {
		out.Reactions = append(out.Reactions, k)
	}
	sort.Strings(out.Reactions)
	if out.Buffs == nil {
		out.Buffs = []string{}
	}
	return out
}

// InfoJSON is GetInfo as JSON.
func InfoJSON() string {
	b, _ := json.Marshal(GetInfo())
	return string(b)
}

// ErrorJSON formats an error the way the WASM exports do: {"error": "..."} plus, for content
// errors, "items": [{kind, id, message}].
func ErrorJSON(err error) string {
	out := struct {
		Err   string      `json:"error"`
		Items []ItemError `json:"items,omitempty"`
	}{Err: err.Error()}
	var ce *ContentError
	if errors.As(err, &ce) {
		out.Items = ce.Items
	}
	b, _ := json.Marshal(out)
	return string(b)
}
