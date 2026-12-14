package osim

import (
	"fmt"
	"math"
	"sort"
	"strings"

	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
)

// Stat keys follow Genshin Optimizer (GO) naming. Values come in GO units: keys ending in "_"
// are percentages written as percent numbers (25 = 25%) and are divided by 100; the others
// (hp, atk, def, eleMas, *_dmgInc) are flat.

type effectKind int

const (
	effStat     effectKind = iota // character stat (StatMod)
	effAtkDmg                     // DMG bonus on matching attacks (AttackMod)
	effAtkCR                      // CRIT Rate on matching attacks (AttackMod)
	effAtkCD                      // CRIT DMG on matching attacks (AttackMod)
	effFlatDmg                    // flat DMG increase on matching attacks (AttackMod)
	effMV                         // talent multiplier (MV) ×(1+value) on matching attacks (AttackMod); flat DMG untouched
	effSpecial                    // separate DMG multiplier: final DMG ×(1+value) (gcsim Elevation, the game's "elevated")
	effCDRed                      // cooldown reduction (CooldownMod)
	effEnemyDef                   // enemy DEF change (DefMod); negative = reduction
	effEnemyRes                   // enemy RES change (ResistMod); negative = reduction
	effEnergy                     // flat energy per accepted trigger (triggered buffs only, ≥ 0.6.0)
)

// effect is a compiled BuffEffect.
type effect struct {
	key      string
	kind     effectKind
	stat     attributes.Stat      // effStat (the first of stats)
	stats    []attributes.Stat    // effStat: every stat it adds to (elemental_dmg_: the 7 elements)
	value    float64              // engine units, per stack
	tags     []attacks.AttackTag  // attack filters; nil = any attack
	element  attributes.Element   // attack element filter; NoElement = any
	elements []attributes.Element // effEnemyRes
	actions  []action.Action      // effCDRed
	from, to int                  // window in frames after (re)start; to < 0 = open
}

func (e *effect) enemy() bool { return e.kind == effEnemyDef || e.kind == effEnemyRes }

func (e *effect) inWindow(elapsed int) bool {
	if elapsed < e.from {
		return false
	}
	return e.to < 0 || elapsed < e.to
}

type plainStat struct {
	stat attributes.Stat
	pct  bool
}

var plainStats = map[string]plainStat{
	"hp":        {attributes.HP, false},
	"hp_":       {attributes.HPP, true},
	"atk":       {attributes.ATK, false},
	"atk_":      {attributes.ATKP, true},
	"def":       {attributes.DEF, false},
	"def_":      {attributes.DEFP, true},
	"eleMas":    {attributes.EM, false},
	"enerRech_": {attributes.ER, true},
	"critRate_": {attributes.CR, true},
	"critDMG_":  {attributes.CD, true},
	"heal_":     {attributes.Heal, true},
	"dmg_":      {attributes.DmgP, true},
	"all_dmg_":  {attributes.DmgP, true},
	"atkSPD_":   {attributes.AtkSpd, true},
}

// GO element keys (ElementWithPhyKey) → gcsim elements.
var goElements = map[string]attributes.Element{
	"pyro":     attributes.Pyro,
	"hydro":    attributes.Hydro,
	"dendro":   attributes.Dendro,
	"electro":  attributes.Electro,
	"cryo":     attributes.Cryo,
	"anemo":    attributes.Anemo,
	"geo":      attributes.Geo,
	"physical": attributes.Physical,
}

// elementalDmgStats are the stats of elemental_dmg_ (All Elemental DMG Bonus: the 7 elements, not
// physical; ≥ 0.6.0).
var elementalDmgStats = []attributes.Stat{
	attributes.PyroP, attributes.HydroP, attributes.DendroP, attributes.ElectroP,
	attributes.CryoP, attributes.AnemoP, attributes.GeoP,
}

// GO hit moves → gcsim attack tags.
var goMoves = map[string][]attacks.AttackTag{
	"normal":   {attacks.AttackTagNormal},
	"charged":  {attacks.AttackTagExtra},
	"plunging": {attacks.AttackTagPlunge},
	"skill":    {attacks.AttackTagElementalArt, attacks.AttackTagElementalArtHold},
	"burst":    {attacks.AttackTagElementalBurst},
}

var allResElements = []attributes.Element{
	attributes.Pyro, attributes.Hydro, attributes.Dendro, attributes.Electro,
	attributes.Cryo, attributes.Anemo, attributes.Geo, attributes.Physical,
}

func init() {
	for k, e := range goElements {
		plainStats[k+"_dmg_"] = plainStat{attributes.EleToDmgP(e), true}
	}
}

// ParseElement maps a GO element key to a gcsim element (physical included).
func ParseElement(s string) (attributes.Element, error) {
	if e, ok := goElements[strings.ToLower(strings.TrimSpace(s))]; ok {
		return e, nil
	}
	return attributes.NoElement, fmt.Errorf("unknown element %q", s)
}

// StatKeys lists every supported effect stat key (for docs and osimInfo).
func StatKeys() []string {
	set := map[string]bool{}
	for k := range plainStats {
		set[k] = true
	}
	for m := range goMoves {
		for _, suf := range []string{"_dmg_", "_critRate_", "_critDMG_", "_dmgInc", "_mv_", "_specialDmg_"} {
			set[m+suf] = true
		}
	}
	for e := range goElements {
		for _, suf := range []string{"_critRate_", "_critDMG_", "_dmgInc", "_mv_", "_specialDmg_", "_res_shred_", "_enemyRes_"} {
			set[e+suf] = true
		}
	}
	for _, k := range []string{"dmgInc", "all_dmgInc", "mv_", "specialDmg_", "cdRed_", "skillCDRed_", "burstCDRed_", "def_shred_", "enemyDefRed_", "res_shred_", "elemental_dmg_", "energy"} {
		set[k] = true
	}
	out := make([]string, 0, len(set))
	for k := range set {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

// PlainStat maps a GO stat key that is a plain character stat (no attack filter) to a gcsim
// stat and converts the value to gcsim units. Used for ascension stats.
func PlainStat(key string, value float64) (attributes.Stat, float64, bool) {
	p, ok := plainStats[key]
	if !ok {
		return attributes.NoStat, 0, false
	}
	if p.pct {
		value /= 100
	}
	return p.stat, value, true
}

// compileEffect maps one BuffEffect to an engine effect.
func compileEffect(in Effect) (effect, error) {
	key := strings.TrimSpace(in.Stat)
	out := effect{key: key, from: 0, to: -1}
	if in.Window != nil {
		if in.Window.FromS < 0 || in.Window.ToS <= in.Window.FromS {
			return out, fmt.Errorf("effect %v: window must have 0 <= fromS < toS", key)
		}
		out.from = secToFrames(in.Window.FromS)
		out.to = secToFrames(in.Window.ToS)
	}
	pct := in.Value / 100

	if p, ok := plainStats[key]; ok {
		out.kind = effStat
		out.stat = p.stat
		out.stats = []attributes.Stat{p.stat}
		out.value = in.Value
		if p.pct {
			out.value = pct
		}
		return out, nil
	}

	switch key {
	case "elemental_dmg_":
		out.kind = effStat
		out.stat = elementalDmgStats[0]
		out.stats = elementalDmgStats
		out.value = pct
		return out, nil
	case "energy":
		if math.IsNaN(in.Value) || math.IsInf(in.Value, 0) || in.Value < 0 {
			return out, fmt.Errorf("effect energy: value must be a finite number >= 0, got %v", in.Value)
		}
		out.kind = effEnergy
		out.value = in.Value
		return out, nil
	case "dmgInc", "all_dmgInc":
		out.kind = effFlatDmg
		out.value = in.Value
		return out, nil
	case "mv_":
		out.kind, out.value = effMV, pct
		return out, nil
	case "specialDmg_":
		out.kind, out.value = effSpecial, pct
		return out, nil
	case "cdRed_":
		out.kind = effCDRed
		out.value = pct
		out.actions = []action.Action{action.ActionSkill, action.ActionBurst}
		return out, nil
	case "skillCDRed_":
		out.kind = effCDRed
		out.value = pct
		out.actions = []action.Action{action.ActionSkill}
		return out, nil
	case "burstCDRed_":
		out.kind = effCDRed
		out.value = pct
		out.actions = []action.Action{action.ActionBurst}
		return out, nil
	case "def_shred_", "enemyDefRed_":
		out.kind = effEnemyDef
		out.value = -pct
		return out, nil
	case "res_shred_":
		out.kind = effEnemyRes
		out.value = -pct
		out.elements = allResElements
		return out, nil
	}

	// <move>_dmg_, <move>_critRate_, <move>_critDMG_, <move>_dmgInc
	for m, tags := range goMoves {
		rest, ok := strings.CutPrefix(key, m+"_")
		if !ok {
			continue
		}
		out.tags = tags
		switch rest {
		case "dmg_":
			out.kind, out.value = effAtkDmg, pct
		case "critRate_":
			out.kind, out.value = effAtkCR, pct
		case "critDMG_":
			out.kind, out.value = effAtkCD, pct
		case "dmgInc":
			out.kind, out.value = effFlatDmg, in.Value
		case "mv_":
			out.kind, out.value = effMV, pct
		case "specialDmg_":
			out.kind, out.value = effSpecial, pct
		default:
			return out, fmt.Errorf("unknown stat key %q", key)
		}
		return out, nil
	}

	// <element>_critRate_, <element>_critDMG_, <element>_dmgInc, <element>_res_shred_, <element>_enemyRes_
	for name, ele := range goElements {
		rest, ok := strings.CutPrefix(key, name+"_")
		if !ok {
			continue
		}
		out.element = ele
		switch rest {
		case "critRate_":
			out.kind, out.value = effAtkCR, pct
		case "critDMG_":
			out.kind, out.value = effAtkCD, pct
		case "dmgInc":
			out.kind, out.value = effFlatDmg, in.Value
		case "mv_":
			out.kind, out.value = effMV, pct
		case "specialDmg_":
			out.kind, out.value = effSpecial, pct
		case "res_shred_":
			out.kind, out.value = effEnemyRes, -pct
			out.elements = []attributes.Element{ele}
			out.element = attributes.NoElement
		case "enemyRes_":
			out.kind, out.value = effEnemyRes, pct
			out.elements = []attributes.Element{ele}
			out.element = attributes.NoElement
		default:
			return out, fmt.Errorf("unknown stat key %q", key)
		}
		return out, nil
	}
	return out, fmt.Errorf("unknown stat key %q", key)
}

func secToFrames(s float64) int {
	if s <= 0 {
		return 0
	}
	return int(s*60 + 0.5)
}
