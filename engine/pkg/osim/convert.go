package osim

import (
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"

	"github.com/genshinsim/gcsim/internal/characters/osimgeneric"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
)

var weaponClasses = map[string]info.WeaponClass{
	"sword":    info.WeaponClassSword,
	"claymore": info.WeaponClassClaymore,
	"polearm":  info.WeaponClassSpear,
	"spear":    info.WeaponClassSpear,
	"bow":      info.WeaponClassBow,
	"catalyst": info.WeaponClassCatalyst,
}

var icdTags = map[string]attacks.ICDTag{
	"none":           attacks.ICDTagNone,
	"normal":         attacks.ICDTagNormalAttack,
	"normalattack":   attacks.ICDTagNormalAttack,
	"charged":        attacks.ICDTagExtraAttack,
	"charge":         attacks.ICDTagExtraAttack,
	"extra":          attacks.ICDTagExtraAttack,
	"extraattack":    attacks.ICDTagExtraAttack,
	"plunge":         attacks.ICDTagNone,
	"skill":          attacks.ICDTagElementalArt,
	"elementalart":   attacks.ICDTagElementalArt,
	"skillhold":      attacks.ICDTagElementalArtHold,
	"burst":          attacks.ICDTagElementalBurst,
	"elementalburst": attacks.ICDTagElementalBurst,
}

var strikeTypes = map[string]attacks.StrikeType{
	"default": attacks.StrikeTypeDefault,
	"slash":   attacks.StrikeTypeSlash,
	"blunt":   attacks.StrikeTypeBlunt,
	"pierce":  attacks.StrikeTypePierce,
	"spear":   attacks.StrikeTypeSpear,
}

var scalingStats = map[string]osimgeneric.ScalingStat{
	"atk": osimgeneric.ScaleATK,
	"hp":  osimgeneric.ScaleHP,
	"def": osimgeneric.ScaleDEF,
	"em":  osimgeneric.ScaleEM,
}

var frameKeys = []string{"attack", "charge", "plunge", "skill", "burst", "dash", "jump"}

func toFrames(v float64) int { return int(math.Round(v)) }

func convertCharacter(in *Character, reg *registry) (*osimgeneric.Definition, error) {
	var errs []error
	fail := func(format string, a ...any) { errs = append(errs, fmt.Errorf(format, a...)) }

	def := &osimgeneric.Definition{ID: in.ID, Name: in.Name, Template: keys.NoChar}

	ele, err := ParseElement(in.Base.Element)
	if err != nil || ele == attributes.Physical {
		fail("base.element: invalid element %q", in.Base.Element)
	}
	def.Element = ele
	w, ok := weaponClasses[strings.ToLower(in.Base.Weapon)]
	if !ok {
		fail("base.weapon: invalid weapon type %q", in.Base.Weapon)
	}
	def.Weapon = w
	def.Rarity = in.Base.Rarity
	if t := strings.TrimSpace(in.Base.Template); t != "" {
		ref, err := resolveCharRef(t, nil)
		switch {
		case err != nil:
			fail("base.template: %v", err)
		case osimgeneric.IsCustom(ref.keys[0]):
			fail("base.template cannot be a custom character")
		default:
			def.Template = ref.keys[0]
		}
	}

	def.BaseHP, def.BaseATK, def.BaseDEF = in.Stats.HP, in.Stats.ATK, in.Stats.DEF
	if k := strings.TrimSpace(in.Stats.AscensionStat.Key); k != "" {
		s, v, ok := PlainStat(k, in.Stats.AscensionStat.Value)
		if !ok || !osimgeneric.AscensionStatSupported(s) {
			fail("stats.ascensionStat: unsupported key %q", k)
		}
		def.AscStat, def.AscValue = s, v
	}

	conv := func(group string, hits []Hit) []osimgeneric.Hit {
		out := make([]osimgeneric.Hit, 0, len(hits))
		for i := range hits {
			h, err := convertHit(group, &hits[i], def)
			if err != nil {
				fail("talents.%v[%v] (%v): %v", group, i, hits[i].Name, err)
				continue
			}
			out = append(out, h)
		}
		return out
	}

	// normal attack: steps
	normal := conv("normal", in.Talents.Normal)
	if len(errs) == 0 {
		steps, err := normalSteps(in.Talents.Normal, normal)
		if err != nil {
			fail("talents.normal: %v", err)
		}
		def.Normal = steps
	}
	def.Charged = conv("charged", in.Talents.Charged)

	plunge := conv("plunge", in.Talents.Plunge)
	if len(plunge) == len(in.Talents.Plunge) {
		for i, h := range plunge {
			kind := strings.ToLower(in.Talents.Plunge[i].Plunge)
			if kind == "" {
				name := strings.ToLower(h.Name)
				switch {
				case strings.Contains(name, "low"):
					kind = "low"
				case strings.Contains(name, "high"):
					kind = "high"
				default:
					kind = "collision"
				}
			}
			switch kind {
			case "low":
				def.PlungeLow = append(def.PlungeLow, h)
			case "high":
				def.PlungeHigh = append(def.PlungeHigh, h)
			case "collision":
				def.PlungeCollision = append(def.PlungeCollision, h)
			default:
				fail("talents.plunge[%v]: plunge must be low, high or collision, got %q", i, kind)
			}
		}
		// a single "Plunge DMG" line serves both plunges
		if len(def.PlungeLow) == 0 {
			def.PlungeLow = firstNonEmpty(def.PlungeHigh, def.PlungeCollision)
		}
		if len(def.PlungeHigh) == 0 {
			def.PlungeHigh = firstNonEmpty(def.PlungeLow, def.PlungeCollision)
		}
	}
	def.Skill = conv("skill", in.Talents.Skill)
	def.Burst = conv("burst", in.Talents.Burst)
	if len(def.Skill) == 0 && len(def.Burst) == 0 && len(errs) == 0 {
		fail("talents: at least one skill or burst hit is required")
	}

	sim := in.Simulation
	for k, v := range sim.Frames {
		if v < 0 || v > 1200 {
			fail("simulation.frames.%v: must be 0-1200 frames, got %v", k, v)
			continue
		}
		f := toFrames(v)
		switch k {
		case "attack":
			def.Frames.Attack = f
		case "charge":
			def.Frames.Charge = f
		case "plunge":
			def.Frames.Plunge = f
		case "skill":
			def.Frames.Skill = f
		case "burst":
			def.Frames.Burst = f
		case "dash":
			def.Frames.Dash = f
		case "jump":
			def.Frames.Jump = f
		default:
			fail("simulation.frames: unknown action %q (use %v)", k, strings.Join(frameKeys, ", "))
		}
	}
	def.ParticleCount = sim.Particles.Skill
	def.ParticleElement = ele
	if pe := strings.TrimSpace(sim.Particles.Element); pe != "" {
		e, err := ParseElement(pe)
		if err != nil || e == attributes.Physical {
			fail("simulation.particles.element: invalid element %q", pe)
		}
		def.ParticleElement = e
	}
	def.EnergyCost = sim.BurstCost
	if sim.SkillCooldownS < 0 || sim.BurstCooldownS < 0 {
		fail("simulation: cooldowns must be >= 0")
	}
	def.SkillCD = secToFrames(sim.SkillCooldownS)
	def.BurstCD = secToFrames(sim.BurstCooldownS)

	for _, p := range in.Passives {
		if p.BuffID == "" {
			continue
		}
		if _, ok := reg.buffs[p.BuffID]; !ok {
			fail("passive %v: buff %q is not in this content", p.Key, p.BuffID)
			continue
		}
		def.Passives = append(def.Passives, osimgeneric.Passive{Key: strings.ToUpper(p.Key), BuffID: p.BuffID})
	}

	if err := errors.Join(errs...); err != nil {
		return nil, err
	}
	return def, nil
}

func firstNonEmpty(lists ...[]osimgeneric.Hit) []osimgeneric.Hit {
	for _, l := range lists {
		if len(l) > 0 {
			return l
		}
	}
	return nil
}

// normalSteps groups normal attack hits into steps: by the optional "step" field, else one
// hit per step.
func normalSteps(raw []Hit, hits []osimgeneric.Hit) ([][]osimgeneric.Hit, error) {
	if len(hits) == 0 {
		return nil, errors.New("at least one normal attack hit is required")
	}
	useSteps := false
	for _, h := range raw {
		if h.Step > 0 {
			useSteps = true
			break
		}
	}
	if !useSteps {
		out := make([][]osimgeneric.Hit, len(hits))
		for i := range hits {
			out[i] = []osimgeneric.Hit{hits[i]}
		}
		return out, nil
	}
	byStep := map[int][]osimgeneric.Hit{}
	for i, h := range raw {
		if h.Step < 1 {
			return nil, fmt.Errorf("hit %v (%v): when any hit has a step, every hit needs one (>= 1)", i, h.Name)
		}
		byStep[h.Step] = append(byStep[h.Step], hits[i])
	}
	steps := make([]int, 0, len(byStep))
	for s := range byStep {
		steps = append(steps, s)
	}
	sort.Ints(steps)
	out := make([][]osimgeneric.Hit, 0, len(steps))
	for i, s := range steps {
		if s != i+1 {
			return nil, fmt.Errorf("steps must be numbered 1..N without gaps (missing step %v)", i+1)
		}
		out = append(out, byStep[s])
	}
	return out, nil
}

func convertHit(group string, in *Hit, def *osimgeneric.Definition) (osimgeneric.Hit, error) {
	h := osimgeneric.Hit{Name: in.Name, HitFrame: -1, Count: 1, Durability: 25}
	if h.Name == "" {
		h.Name = group
	}
	// element: physical for weapon attacks except catalysts, the character's element otherwise
	switch strings.TrimSpace(in.Element) {
	case "":
		h.Element = def.Element
		if (group == "normal" || group == "charged" || group == "plunge") && def.Weapon != info.WeaponClassCatalyst {
			h.Element = attributes.Physical
		}
	default:
		e, err := ParseElement(in.Element)
		if err != nil {
			return h, err
		}
		h.Element = e
	}
	if len(in.Scaling) == 0 {
		return h, errors.New("no scaling")
	}
	for _, s := range in.Scaling {
		st, ok := scalingStats[strings.ToLower(s.Stat)]
		if !ok {
			return h, fmt.Errorf("scaling stat must be atk, hp, def or em, got %q", s.Stat)
		}
		if len(s.Values) == 0 || len(s.Values) > 15 {
			return h, fmt.Errorf("scaling %v: 1-15 talent level values required, got %v", s.Stat, len(s.Values))
		}
		for _, v := range s.Values {
			if v < 0 || v > 50 || math.IsNaN(v) {
				return h, fmt.Errorf("scaling %v: multipliers must be 0-50 (fractions, 1.2 = 120%%), got %v", s.Stat, v)
			}
		}
		h.Scaling = append(h.Scaling, osimgeneric.Scaling{Stat: st, Values: append([]float64(nil), s.Values...)})
	}

	icd := normalizeName(in.ICD)
	if icd == "" {
		switch group {
		case "normal":
			icd = "normal"
		case "charged":
			icd = "charged"
		case "plunge":
			icd = "none"
		default:
			icd = group
		}
	}
	tag, ok := icdTags[icd]
	if !ok {
		return h, fmt.Errorf("unknown icd %q (use none, normal, charged, skill, skillhold, burst)", in.ICD)
	}
	h.ICDTag = tag
	h.ICDGroup = attacks.ICDGroupDefault

	if in.Strike != "" {
		st, ok := strikeTypes[strings.ToLower(in.Strike)]
		if !ok {
			return h, fmt.Errorf("unknown strike %q", in.Strike)
		}
		h.StrikeType = st
	} else {
		h.StrikeType = defaultStrike(group, def.Weapon)
	}

	if in.HitFrame != nil {
		if *in.HitFrame < 0 || *in.HitFrame > 3600 {
			return h, fmt.Errorf("hitFrame must be 0-3600, got %v", *in.HitFrame)
		}
		h.HitFrame = toFrames(*in.HitFrame)
	}
	if in.Count > 1 {
		h.Count = in.Count
		h.Interval = toFrames(in.IntervalFrames)
		if h.Interval < 1 {
			return h, errors.New("count > 1 needs intervalFrames >= 1")
		}
	}
	if in.Durability != nil {
		if *in.Durability < 0 || *in.Durability > 100 {
			return h, fmt.Errorf("durability must be 0-100, got %v", *in.Durability)
		}
		h.Durability = info.Durability(*in.Durability)
	}
	if in.Radius < 0 || in.Radius > 30 {
		return h, fmt.Errorf("radius must be 0-30, got %v", in.Radius)
	}
	h.Radius = in.Radius
	return h, nil
}

func defaultStrike(group string, w info.WeaponClass) attacks.StrikeType {
	switch group {
	case "plunge":
		return attacks.StrikeTypeBlunt
	case "normal", "charged":
		switch w {
		case info.WeaponClassSword:
			return attacks.StrikeTypeSlash
		case info.WeaponClassClaymore:
			return attacks.StrikeTypeBlunt
		case info.WeaponClassSpear:
			return attacks.StrikeTypeSpear
		case info.WeaponClassBow:
			return attacks.StrikeTypePierce
		}
	}
	return attacks.StrikeTypeDefault
}
