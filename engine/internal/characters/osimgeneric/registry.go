package osimgeneric

import (
	"errors"
	"fmt"
	"sync"

	"github.com/genshinsim/gcsim/pkg/catalog"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/model"
	"github.com/genshinsim/gcsim/pkg/shortcut"
)

// resolved is a Definition ready to run: frames and hit frames are final.
type resolved struct {
	def        *Definition
	normal     []actionData
	charge     actionData
	low        actionData
	high       actionData
	collision  []Hit
	skill      actionData
	burst      actionData
	avatar     *model.AvatarData
	probeError string // why the template could not be read; empty if fine or no template
}

// SlotInfo describes a slot for diagnostics (WASM osimInfo).
type SlotInfo struct {
	Slot       int    `json:"slot"`
	Key        string `json:"key"`
	Registered bool   `json:"registered"`
	ID         string `json:"id,omitempty"`
	Name       string `json:"name,omitempty"`
	Template   string `json:"template,omitempty"`
	// TemplateFrames is "ok" when the template character's frames are used, otherwise the
	// reason they are not ("" when there is no template).
	TemplateFrames string `json:"templateFrames,omitempty"`
}

var (
	mu          sync.RWMutex
	slots       [Slots]*resolved
	placeholder *resolved

	// Strict makes an unregistered slot an error instead of running the placeholder. The WASM
	// and CLI builds set it; Go tests leave it off so gcsim's all-character tests can run the
	// reserved keys.
	Strict bool

	// ApplyPassiveBuff is set by pkg/osim: it attaches a registered buff to a run, owned by
	// the character at index owner. Used for passives that link a Workshop buff.
	ApplyPassiveBuff func(c *core.Core, buffID string, owner int) error
)

func init() {
	ph, err := resolve(Placeholder())
	if err != nil {
		panic("osimgeneric: placeholder does not resolve: " + err.Error())
	}
	placeholder = ph
	for _, k := range Keys {
		core.RegisterCharFunc(k, NewChar)
		shortcut.CharNameToKey[k.String()] = k
		catalog.CharacterMap[k] = placeholder.avatar
	}
}

// SlotIndex returns the 0-based slot of a reserved key, or -1.
func SlotIndex(k keys.Char) int {
	for i, v := range Keys {
		if v == k {
			return i
		}
	}
	return -1
}

// IsCustom reports whether k is one of the reserved custom character keys.
func IsCustom(k keys.Char) bool { return SlotIndex(k) >= 0 }

// Register resolves def (template frames, catalog data) and puts it in slot (1-based). The
// slot's catalog entry is replaced, so the config parser sees the new element.
func Register(slot int, def *Definition) error {
	if slot < 1 || slot > Slots {
		return fmt.Errorf("custom character slot must be 1-%v, got %v", Slots, slot)
	}
	r, err := resolve(def)
	if err != nil {
		return err
	}
	mu.Lock()
	defer mu.Unlock()
	slots[slot-1] = r
	catalog.CharacterMap[Keys[slot-1]] = r.avatar
	return nil
}

// Resolved is a definition ready to install: frames are final and catalog data is built.
type Resolved = resolved

// Resolve validates def and prepares it (template frames, catalog data) without installing it.
func Resolve(def *Definition) (*Resolved, error) { return resolve(def) }

// Install replaces every slot at once: rs maps 1-based slots to resolved definitions; slots
// missing from rs go back to the placeholder.
func Install(rs map[int]*Resolved) {
	mu.Lock()
	defer mu.Unlock()
	for i := range slots {
		r := rs[i+1]
		slots[i] = r
		if r != nil {
			catalog.CharacterMap[Keys[i]] = r.avatar
		} else {
			catalog.CharacterMap[Keys[i]] = placeholder.avatar
		}
	}
}

// Reset clears every slot back to the placeholder.
func Reset() {
	mu.Lock()
	defer mu.Unlock()
	for i := range slots {
		slots[i] = nil
		catalog.CharacterMap[Keys[i]] = placeholder.avatar
	}
}

// Registered returns the definition in slot (1-based), or nil.
func Registered(slot int) *Definition {
	if slot < 1 || slot > Slots {
		return nil
	}
	mu.RLock()
	defer mu.RUnlock()
	if slots[slot-1] == nil {
		return nil
	}
	return slots[slot-1].def
}

// Info describes every slot.
func Info() []SlotInfo {
	mu.RLock()
	defer mu.RUnlock()
	out := make([]SlotInfo, 0, Slots)
	for i, r := range slots {
		si := SlotInfo{Slot: i + 1, Key: Keys[i].String()}
		if r != nil {
			si.Registered = true
			si.ID = r.def.ID
			si.Name = r.def.Name
			if r.def.Template != keys.NoChar {
				si.Template = r.def.Template.String()
				si.TemplateFrames = "ok"
				if r.probeError != "" {
					si.TemplateFrames = r.probeError
				}
			}
		}
		out = append(out, si)
	}
	return out
}

func lookup(k keys.Char) (*resolved, error) {
	i := SlotIndex(k)
	if i < 0 {
		return nil, fmt.Errorf("%v is not a custom character key", k)
	}
	mu.RLock()
	r := slots[i]
	mu.RUnlock()
	if r != nil {
		return r, nil
	}
	if Strict {
		return nil, fmt.Errorf("%v: no custom character registered in slot %v (call registerCustomContent before parsing the config)", k, i+1)
	}
	return placeholder, nil
}

func validate(def *Definition) error {
	if def == nil {
		return errors.New("nil definition")
	}
	var errs []error
	if def.Element == attributes.NoElement || def.Element == attributes.Physical || def.Element > attributes.Geo {
		errs = append(errs, fmt.Errorf("invalid element %v", def.Element))
	}
	if def.Rarity != 4 && def.Rarity != 5 {
		errs = append(errs, fmt.Errorf("rarity must be 4 or 5, got %v", def.Rarity))
	}
	if def.BaseHP <= 0 || def.BaseATK <= 0 || def.BaseDEF <= 0 {
		errs = append(errs, errors.New("base hp, atk and def must be > 0"))
	}
	if len(def.Normal) == 0 {
		errs = append(errs, errors.New("at least one normal attack hit is required"))
	}
	if len(def.Normal) > 10 {
		errs = append(errs, errors.New("at most 10 normal attack steps"))
	}
	if def.EnergyCost <= 0 {
		errs = append(errs, errors.New("burst energy cost must be > 0"))
	}
	if def.SkillCD < 0 || def.BurstCD < 0 {
		errs = append(errs, errors.New("cooldowns must be >= 0"))
	}
	if def.ParticleCount < 0 {
		errs = append(errs, errors.New("particle count must be >= 0"))
	}
	if IsCustom(def.Template) {
		errs = append(errs, errors.New("template cannot be a custom character"))
	}
	check := func(group string, hits []Hit) {
		for i := range hits {
			h := &hits[i]
			if len(h.Scaling) == 0 {
				errs = append(errs, fmt.Errorf("%v hit %v (%v): no scaling", group, i+1, h.Name))
			}
			for _, s := range h.Scaling {
				if len(s.Values) == 0 {
					errs = append(errs, fmt.Errorf("%v hit %v (%v): empty multiplier table", group, i+1, h.Name))
				}
			}
			if h.Count < 1 {
				h.Count = 1
			}
			if h.Count > 1 && h.Interval < 1 {
				errs = append(errs, fmt.Errorf("%v hit %v (%v): repeated hits need an interval >= 1 frame", group, i+1, h.Name))
			}
			if h.Count > 600 {
				errs = append(errs, fmt.Errorf("%v hit %v (%v): at most 600 repeats", group, i+1, h.Name))
			}
		}
	}
	for i, step := range def.Normal {
		if len(step) == 0 {
			errs = append(errs, fmt.Errorf("normal attack step %v has no hits", i+1))
		}
		check(fmt.Sprintf("normal step %v", i+1), step)
	}
	check("charged", def.Charged)
	check("plunge (low)", def.PlungeLow)
	check("plunge (high)", def.PlungeHigh)
	check("plunge (collision)", def.PlungeCollision)
	check("skill", def.Skill)
	check("burst", def.Burst)
	return errors.Join(errs...)
}

func resolve(def *Definition) (*resolved, error) {
	if err := validate(def); err != nil {
		return nil, err
	}
	r := &resolved{def: def}

	var pr *probeResult
	if def.Template != keys.NoChar {
		var err error
		pr, err = probeTemplate(def.Template)
		if err != nil {
			r.probeError = err.Error()
			pr = nil
		}
	}

	// normal attack chain
	steps := len(def.Normal)
	r.normal = make([]actionData, steps)
	for i, hits := range def.Normal {
		var base *probed
		if pr != nil && len(pr.normal) > 0 {
			base = &pr.normal[min(i, len(pr.normal)-1)]
		}
		r.normal[i] = build("normal", base, defaultNormal(def.Weapon, i, steps), def.Frames.Attack, hits)
	}

	var p *probed
	if pr != nil {
		p = pr.charge
	}
	r.charge = build("charge", p, defaultCharge(def.Weapon), def.Frames.Charge, def.Charged)

	p = nil
	if pr != nil {
		p = pr.low
	}
	r.low = build("plunge", p, defaultPlunge(), def.Frames.Plunge, def.PlungeLow)
	p = nil
	if pr != nil {
		p = pr.high
	}
	r.high = build("plunge", p, defaultPlunge(), def.Frames.Plunge, def.PlungeHigh)
	// the collision hit lands a little before the low plunge impact
	r.collision = make([]Hit, len(def.PlungeCollision))
	copy(r.collision, def.PlungeCollision)
	for i := range r.collision {
		if r.collision[i].HitFrame < 0 {
			r.collision[i].HitFrame = max(1, defaultHitFrame("plunge", r.low.frames, 0)-6)
		}
		if r.collision[i].Count < 1 {
			r.collision[i].Count = 1
		}
	}

	p = nil
	if pr != nil {
		p = pr.skill
	}
	r.skill = build("skill", p, defaultSkill(), def.Frames.Skill, def.Skill)
	p = nil
	if pr != nil {
		p = pr.burst
	}
	r.burst = build("burst", p, defaultBurst(), def.Frames.Burst, def.Burst)

	avatar, err := buildAvatar(def)
	if err != nil {
		return nil, err
	}
	r.avatar = avatar
	return r, nil
}

// build picks the frame table (template, else default), stretches it to the user's animation
// length if given, and gives every hit without a hit frame the template's (or a default one).
func build(group string, base *probed, def actionData, userAnim int, hits []Hit) actionData {
	t := def.frames
	var templateHits []int
	if base != nil {
		t = base.frames
		templateHits = base.hitFrames
	}
	factor := 1.0
	if userAnim > 0 && t.anim > 0 {
		factor = float64(userAnim) / float64(t.anim)
		t = t.scaled(userAnim)
	}
	out := actionData{frames: t, hits: make([]Hit, len(hits))}
	copy(out.hits, hits)
	for i := range out.hits {
		h := &out.hits[i]
		if h.Count < 1 {
			h.Count = 1
		}
		if h.HitFrame >= 0 {
			continue
		}
		if i < len(templateHits) {
			h.HitFrame = max(0, scaleFrame(templateHits[i], factor))
			continue
		}
		h.HitFrame = defaultHitFrame(group, t, i)
	}
	return out
}

// ---------- catalog data ----------

func statTemplate(def *Definition) *model.AvatarData {
	if def.Template != keys.NoChar {
		if d := catalog.CharacterMap[def.Template]; d != nil && d.Stats != nil {
			return d
		}
	}
	// curves and ascension steps of a regular character of the same rarity
	if def.Rarity == 5 {
		return catalog.CharacterMap[keys.RaidenShogun]
	}
	return catalog.CharacterMap[keys.Xiangling]
}

var ascProps = map[attributes.Stat]model.FightPropType{
	attributes.HPP:      model.FightPropType_FIGHT_PROP_HP_PERCENT,
	attributes.ATKP:     model.FightPropType_FIGHT_PROP_ATTACK_PERCENT,
	attributes.DEFP:     model.FightPropType_FIGHT_PROP_DEFENSE_PERCENT,
	attributes.CR:       model.FightPropType_FIGHT_PROP_CRITICAL,
	attributes.CD:       model.FightPropType_FIGHT_PROP_CRITICAL_HURT,
	attributes.ER:       model.FightPropType_FIGHT_PROP_CHARGE_EFFICIENCY,
	attributes.Heal:     model.FightPropType_FIGHT_PROP_HEAL_ADD,
	attributes.EM:       model.FightPropType_FIGHT_PROP_ELEMENT_MASTERY,
	attributes.PhyP:     model.FightPropType_FIGHT_PROP_PHYSICAL_ADD_HURT,
	attributes.PyroP:    model.FightPropType_FIGHT_PROP_FIRE_ADD_HURT,
	attributes.ElectroP: model.FightPropType_FIGHT_PROP_ELEC_ADD_HURT,
	attributes.HydroP:   model.FightPropType_FIGHT_PROP_WATER_ADD_HURT,
	attributes.DendroP:  model.FightPropType_FIGHT_PROP_GRASS_ADD_HURT,
	attributes.AnemoP:   model.FightPropType_FIGHT_PROP_WIND_ADD_HURT,
	attributes.GeoP:     model.FightPropType_FIGHT_PROP_ROCK_ADD_HURT,
	attributes.CryoP:    model.FightPropType_FIGHT_PROP_ICE_ADD_HURT,
}

// AscensionStatSupported reports whether s can be a custom character's ascension stat.
func AscensionStatSupported(s attributes.Stat) bool {
	_, ok := ascProps[s]
	return ok
}

var protoElements = map[attributes.Element]model.ElementType{
	attributes.Pyro:    model.ElementType_Fire,
	attributes.Hydro:   model.ElementType_Water,
	attributes.Dendro:  model.ElementType_Grass,
	attributes.Electro: model.ElementType_Electric,
	attributes.Cryo:    model.ElementType_Ice,
	attributes.Anemo:   model.ElementType_Wind,
	attributes.Geo:     model.ElementType_Rock,
}

var protoWeapons = map[info.WeaponClass]model.WeaponType{
	info.WeaponClassSword:    model.WeaponType_WEAPON_SWORD_ONE_HAND,
	info.WeaponClassClaymore: model.WeaponType_WEAPON_CLAYMORE,
	info.WeaponClassSpear:    model.WeaponType_WEAPON_POLE,
	info.WeaponClassBow:      model.WeaponType_WEAPON_BOW,
	info.WeaponClassCatalyst: model.WeaponType_WEAPON_CATALYST,
}

func isBaseProp(t model.FightPropType) bool {
	switch t {
	case model.FightPropType_FIGHT_PROP_BASE_HP, model.FightPropType_FIGHT_PROP_BASE_ATTACK, model.FightPropType_FIGHT_PROP_BASE_DEFENSE:
		return true
	}
	return false
}

// buildAvatar makes catalog data whose level 90/90 base stats are the definition's: the curves
// and ascension steps of a real character (the template, else one of the same rarity) are
// scaled to match, so lower levels follow the usual growth.
func buildAvatar(def *Definition) (*model.AvatarData, error) {
	src := statTemplate(def)
	if src == nil || src.Stats == nil {
		return nil, errors.New("no stat template available")
	}
	at90, err := character.AvatarBaseStat(info.CharacterBase{Level: 90, MaxLevel: 90}, src)
	if err != nil {
		return nil, err
	}
	if at90[attributes.BaseHP] <= 0 || at90[attributes.BaseATK] <= 0 || at90[attributes.BaseDEF] <= 0 {
		return nil, errors.New("stat template has no level 90 base stats")
	}
	kHP := def.BaseHP / at90[attributes.BaseHP]
	kATK := def.BaseATK / at90[attributes.BaseATK]
	kDEF := def.BaseDEF / at90[attributes.BaseDEF]

	// ascension stat steps as fractions of the template's final value
	maxAsc := 0.0
	for _, pd := range src.Stats.PromoData {
		for _, p := range pd.AddProps {
			if !isBaseProp(p.PropType) && p.Value > maxAsc {
				maxAsc = p.Value
			}
		}
	}
	standard := []float64{0, 0, 0.25, 0.5, 0.5, 0.75, 1}

	rarity := model.QualityType_QUALITY_PURPLE
	if def.Rarity == 5 {
		rarity = model.QualityType_QUALITY_ORANGE
	}
	body := src.Body
	if def.Template == keys.NoChar {
		body = model.BodyType_BODY_GIRL
	}
	out := &model.AvatarData{
		Key:         "osim-" + def.ID,
		Rarity:      rarity,
		Body:        body,
		Element:     protoElements[def.Element],
		WeaponClass: protoWeapons[def.Weapon],
		Stats: &model.AvatarStatsData{
			BaseHp:         src.Stats.BaseHp * kHP,
			BaseAtk:        src.Stats.BaseAtk * kATK,
			BaseDef:        src.Stats.BaseDef * kDEF,
			HpCurve:        src.Stats.HpCurve,
			AtkCurve:       src.Stats.AtkCurve,
			DefCruve:       src.Stats.DefCruve,
			ElementMastery: 0,
		},
	}
	ascProp, hasAsc := ascProps[def.AscStat]
	for i, pd := range src.Stats.PromoData {
		npd := &model.PromotionData{MaxLevel: pd.MaxLevel}
		ascFrac := -1.0
		for _, p := range pd.AddProps {
			switch p.PropType {
			case model.FightPropType_FIGHT_PROP_BASE_HP:
				npd.AddProps = append(npd.AddProps, &model.PromotionAddProp{PropType: p.PropType, Value: p.Value * kHP})
			case model.FightPropType_FIGHT_PROP_BASE_ATTACK:
				npd.AddProps = append(npd.AddProps, &model.PromotionAddProp{PropType: p.PropType, Value: p.Value * kATK})
			case model.FightPropType_FIGHT_PROP_BASE_DEFENSE:
				npd.AddProps = append(npd.AddProps, &model.PromotionAddProp{PropType: p.PropType, Value: p.Value * kDEF})
			default:
				if maxAsc > 0 {
					ascFrac = p.Value / maxAsc
				}
			}
		}
		if ascFrac < 0 {
			ascFrac = 0
			if maxAsc == 0 && i < len(standard) {
				ascFrac = standard[i]
			}
		}
		if hasAsc && def.AscValue != 0 && ascFrac > 0 {
			npd.AddProps = append(npd.AddProps, &model.PromotionAddProp{PropType: ascProp, Value: def.AscValue * ascFrac})
		}
		out.Stats.PromoData = append(out.Stats.PromoData, npd)
	}
	return out, nil
}
