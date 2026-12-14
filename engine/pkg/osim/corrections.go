package osim

import (
	"fmt"
	"maps"
	"math"
	"sort"
	"strings"

	"github.com/genshinsim/gcsim/internal/characters/osimgeneric"
	"github.com/genshinsim/gcsim/pkg/catalog"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/osim/betakit"
	"github.com/genshinsim/gcsim/pkg/osim/tables"
)

// Correction changes a character the engine already implements (engine/OSIM.md §5.5): base
// stats, ascension stat, talent multiplier tables, constellation switches, burst energy cost,
// beta kit. Every field is optional.
type Correction struct {
	// Character is resolved like other character references (GO key, gcsim key or alias).
	Character string `json:"character"`
	// BaseFactor multiplies the character's base HP / ATK / DEF at every level (1 = unchanged).
	BaseFactor *BaseFactor `json:"baseFactor,omitempty"`
	// AscensionStat replaces the built-in ascension bonus: a GO stat key and its A6 value in GO
	// units. Lower ascension phases get the built-in stat's fraction of it.
	AscensionStat *AscensionStat `json:"ascensionStat,omitempty"`
	// Tables maps a talent table name (talents.json) to the whole table, with exactly the
	// built-in table's structure (fractions: 1.2 = 120%).
	Tables map[string]any `json:"tables,omitempty"`
	// DisabledCons switches the character's own effect of these constellations (1-6) off.
	DisabledCons []float64 `json:"disabledCons,omitempty"`
	// EnergyCost replaces the burst energy cost.
	EnergyCost *float64 `json:"energyCost,omitempty"`
	// BetaKit runs the character's beta kit instead of the live one (≥ 0.6.0): the profile param
	// beta=1 is set before the character is created, for generated and script char lines alike.
	// Only for characters with a beta kit (pkg/osim/betakit).
	BetaKit bool `json:"betaKit,omitempty"`
}

type BaseFactor struct {
	HP  *float64 `json:"hp,omitempty"`
	ATK *float64 `json:"atk,omitempty"`
	DEF *float64 `json:"def,omitempty"`
}

type AscensionStat struct {
	Stat string `json:"stat"`
	// Key is accepted as an alias of Stat (the app's CharacterCorrection uses { key, value }).
	Key   string  `json:"key,omitempty"`
	Value float64 `json:"value"`
}

// correction is a validated Correction.
type correction struct {
	raw        string
	keys       []keys.Char
	baseFactor [3]float64 // hp, atk, def
	hasAsc     bool
	ascStat    attributes.Stat
	ascValue   float64 // gcsim units
	tables     []tableSet
	consOff    []int
	hasEnergy  bool
	energy     float64
	betaKit    bool
}

type tableSet struct {
	t    *tables.Table
	rows [][]float64
}

var baseStats = [3]attributes.Stat{attributes.BaseHP, attributes.BaseATK, attributes.BaseDEF}

// ascensionFractions are the ascension stat's share at A0…A6 when the built-in one is unknown.
var ascensionFractions = []float64{0, 0, 0.25, 0.5, 0.5, 0.75, 1}

func init() {
	character.OnProfile = func(p info.CharacterProfile) info.CharacterProfile {
		corr := current().corrections[p.Base.Key]
		if corr == nil || !corr.betaKit {
			return p
		}
		// a copy: p.Params is the parsed config's map, shared by every run of that config
		params := make(map[string]int, len(p.Params)+1)
		maps.Copy(params, p.Params)
		params[betakit.Param] = 1
		p.Params = params
		return p
	}
	character.OnNew = func(c *character.CharWrapper) {
		corr := current().corrections[c.Base.Key]
		if corr == nil {
			return
		}
		for _, n := range corr.consOff {
			c.SetConsOff(n, true)
		}
	}
	character.OnAdded = func(c *character.CharWrapper) {
		corr := current().corrections[c.Base.Key]
		if corr == nil || !corr.hasEnergy {
			return
		}
		c.EnergyMax = corr.energy
	}
	character.OnBaseStats = func(c *character.CharWrapper, base []float64) {
		corr := current().corrections[c.Base.Key]
		if corr == nil {
			return
		}
		corr.applyBaseStats(c, base)
	}
}

func finite(v float64) bool { return !math.IsNaN(v) && !math.IsInf(v, 0) }

// compileCorrections validates the corrections of a document. Problems are returned as items.
func compileCorrections(list []Correction) (map[keys.Char]*correction, []ItemError) {
	out := map[keys.Char]*correction{}
	var items []ItemError
	for i := range list {
		in := &list[i]
		id := strings.TrimSpace(in.Character)
		var errs []string
		fail := func(format string, a ...any) { errs = append(errs, fmt.Sprintf(format, a...)) }

		corr := &correction{raw: id, baseFactor: [3]float64{1, 1, 1}}
		ref, err := resolveCharRef(id, nil)
		switch {
		case id == "":
			fail("missing character")
		case err != nil:
			fail("%v", err)
		case ref.self:
			fail(`"self" is not a character here`)
		default:
			for _, k := range ref.keys {
				if osimgeneric.IsCustom(k) {
					fail("%v is a custom character slot; edit the Workshop character instead", k)
					continue
				}
				if _, ok := core.NewCharFuncMap[k]; !ok {
					fail("character %v is not implemented by the engine", k)
					continue
				}
				if prev, dup := out[k]; dup {
					fail("%v is already corrected by %q", k, prev.raw)
					continue
				}
				corr.keys = append(corr.keys, k)
			}
		}

		if b := in.BaseFactor; b != nil {
			for j, v := range []*float64{b.HP, b.ATK, b.DEF} {
				if v == nil {
					continue
				}
				if !finite(*v) || *v <= 0 {
					fail("baseFactor.%v must be a finite number > 0, got %v", []string{"hp", "atk", "def"}[j], *v)
					continue
				}
				corr.baseFactor[j] = *v
			}
		}

		if a := in.AscensionStat; a != nil {
			key := strings.TrimSpace(a.Stat)
			if key == "" {
				key = strings.TrimSpace(a.Key)
			}
			s, v, ok := PlainStat(key, a.Value)
			switch {
			case !ok || !osimgeneric.AscensionStatSupported(s):
				fail("ascensionStat: unknown stat key %q", key)
			case !finite(a.Value) || a.Value < 0:
				fail("ascensionStat: value must be a finite number >= 0, got %v", a.Value)
			default:
				corr.hasAsc, corr.ascStat, corr.ascValue = true, s, v
			}
		}

		if len(in.Tables) > 0 && len(corr.keys) > 0 {
			names := make([]string, 0, len(in.Tables))
			for n := range in.Tables {
				names = append(names, n)
			}
			sort.Strings(names)
			for _, n := range names {
				// travelers: the keys of one reference share the same tables
				var t *tables.Table
				for _, k := range corr.keys {
					if t = tables.Lookup(k, n); t != nil {
						break
					}
				}
				if t == nil {
					known := tables.Names(corr.keys[0])
					if len(known) == 0 {
						fail("unknown table %q: %v has no correctable tables", n, corr.keys[0])
					} else {
						fail("unknown table %q (%v has %v)", n, corr.keys[0], strings.Join(known, ", "))
					}
					continue
				}
				rows, err := t.Fit(in.Tables[n])
				if err != nil {
					fail("table %q: %v", n, err)
					continue
				}
				corr.tables = append(corr.tables, tableSet{t: t, rows: rows})
			}
		}

		seenCons := map[int]bool{}
		for _, v := range in.DisabledCons {
			n := int(v)
			if float64(n) != v || n < 1 || n > 6 {
				fail("disabledCons: constellation must be 1-6, got %v", v)
				continue
			}
			if !seenCons[n] {
				seenCons[n] = true
				corr.consOff = append(corr.consOff, n)
			}
		}
		sort.Ints(corr.consOff)

		if e := in.EnergyCost; e != nil {
			if !finite(*e) || *e < 0 {
				fail("energyCost must be a finite number >= 0, got %v", *e)
			} else {
				corr.hasEnergy, corr.energy = true, *e
			}
		}

		if in.BetaKit {
			for _, k := range corr.keys {
				if _, ok := betakit.Label(k); !ok {
					fail("betaKit: %v has no beta kit (beta kits: %v)", k, betaKitList())
				}
			}
			corr.betaKit = true
		}

		if len(errs) > 0 {
			items = append(items, ItemError{Kind: "correction", ID: id, Message: strings.Join(errs, "; ")})
			continue
		}
		for _, k := range corr.keys {
			out[k] = corr
		}
	}
	return out, items
}

// applyTables writes the corrected tables. Call with regMu held, after tables.ResetAll.
func applyTables(corrs map[keys.Char]*correction) {
	done := map[*correction]bool{}
	// stable order: by key, so tables shared by two corrected keys end up deterministic
	ks := make([]keys.Char, 0, len(corrs))
	for k := range corrs {
		ks = append(ks, k)
	}
	sort.Slice(ks, func(i, j int) bool { return ks[i] < ks[j] })
	for _, k := range ks {
		corr := corrs[k]
		if done[corr] {
			continue
		}
		done[corr] = true
		for _, ts := range corr.tables {
			ts.t.Set(ts.rows)
		}
	}
}

// applyBaseStats runs at the end of UpdateBaseStats. base is the character's own base stats
// (level curve + ascension) that were added to BaseStats.
func (corr *correction) applyBaseStats(c *character.CharWrapper, base []float64) {
	for i, s := range baseStats {
		if f := corr.baseFactor[i]; f != 1 {
			c.BaseStats[s] += base[s] * (f - 1)
		}
	}
	if !corr.hasAsc {
		return
	}
	data := catalog.CharacterMap[c.Base.Key]
	if data == nil || data.Stats == nil {
		return
	}
	promo := data.Stats.PromoData
	phase := -1
	for i, p := range promo {
		if c.Base.MaxLevel >= int(p.MaxLevel) {
			phase = i
		}
	}
	// built-in ascension stat: the promotion bonus that is not base HP/ATK/DEF
	builtin, a6, now := attributes.NoStat, 0.0, 0.0
	if len(promo) > 0 {
		for _, p := range promo[len(promo)-1].AddProps {
			s := info.ConvertProtoStat(p.PropType)
			if s == attributes.BaseHP || s == attributes.BaseATK || s == attributes.BaseDEF || s == attributes.NoStat {
				continue
			}
			builtin, a6 = s, p.Value
		}
	}
	if phase >= 0 && builtin != attributes.NoStat {
		for _, p := range promo[phase].AddProps {
			if info.ConvertProtoStat(p.PropType) == builtin {
				now = p.Value
			}
		}
	}
	frac := 0.0
	switch {
	case a6 > 0:
		frac = now / a6
	case phase >= 0:
		frac = ascensionFractions[min(phase, len(ascensionFractions)-1)]
	}
	if builtin != attributes.NoStat {
		c.BaseStats[builtin] -= now
	}
	c.BaseStats[corr.ascStat] += corr.ascValue * frac
}

// betaKitList names the characters with a beta kit for error messages ("none" when empty).
func betaKitList() string {
	ks := betakit.Keys()
	if len(ks) == 0 {
		return "none"
	}
	names := make([]string, len(ks))
	for i, k := range ks {
		names[i] = k.String()
	}
	return strings.Join(names, ", ")
}

// BetaKitInfo is one osimInfo().betaKits entry.
type BetaKitInfo struct {
	Label string `json:"label"`
}

// betaKits maps the gcsim key of every character with a beta kit to its label.
func betaKits() map[string]BetaKitInfo {
	out := map[string]BetaKitInfo{}
	for _, k := range betakit.Keys() {
		l, _ := betakit.Label(k)
		out[k.String()] = BetaKitInfo{Label: l}
	}
	return out
}

// correctableKeys lists every character the engine implements (custom slots excluded).
func correctableKeys() []string {
	out := make([]string, 0, len(core.NewCharFuncMap))
	for k := range core.NewCharFuncMap {
		if osimgeneric.IsCustom(k) || k == keys.NoChar || k >= keys.InvalidChar {
			continue
		}
		out = append(out, k.String())
	}
	sort.Strings(out)
	return out
}
