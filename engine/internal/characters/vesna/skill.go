package vesna

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

const (
	armedKey = "vesna-armed-for-action"
	// Armed for Action lasts 15s (skillParam index 10; the datamine's "Armed for Action Duration")
	armedDuration = 15 * 60
	skillCD       = 18 * 60

	// Sword Essence is kept in sixths: a wind pinion regenerates 1/6 of an Essence (community
	// testing: 6 pinions refill 1 Essence)
	essencePerStack = 6
	maxEssence      = 3 * essencePerStack
	skillEssence    = 2 * essencePerStack
	pinionEssence   = 1
	maxLv3Uses      = 3

	// estimate: energy is unknown. The initial skill hit generates 3 Anemo particles; every
	// Windborne Sword that hits generates 1 more, at most once every 2s. With the 18s skill CD this
	// is ~6-7 particles per Armed for Action instance, which puts a solo-Anemo team at roughly
	// 120-135% ER for one burst per rotation, in line with the published guides.
	skillParticles          = 3
	windborneParticles      = 1
	particleICDKey          = "vesna-particle-icd"
	skillParticleICD        = 1 * 60
	windborneParticleICD    = 2 * 60
	windborneParticleICDKey = "vesna-windborne-particle-icd"
)

// estimated: no frame count yet. All skill frames, hitmarks and hitboxes below are guesses
// modelled on other Snezhnaya / 5* sword users (Odette's tap skill is 40-42 frames).
const (
	skillHitmark = 20

	windborne1Hitmark = 16

	windborne2Hitmark      = 16
	windborne2BladeHitmark = 30

	windborne3FinalHitmark = 58

	pinionDelay = 6
)

var (
	skillFrames      []int
	windborne1Frames []int
	windborne2Frames []int
	windborne3Frames []int

	// estimated: no frame count yet
	windborne3BladeHitmarks = []int{22, 28, 34, 40}
)

func init() {
	// estimated: no frame count yet
	skillFrames = frames.InitAbilSlice(40) // E -> W
	skillFrames[action.ActionAttack] = 32
	skillFrames[action.ActionSkill] = 32
	skillFrames[action.ActionBurst] = 32
	skillFrames[action.ActionDash] = 30
	skillFrames[action.ActionJump] = 31
	skillFrames[action.ActionSwap] = 30

	windborne1Frames = frames.InitAbilSlice(38) // Lv1 -> W
	windborne1Frames[action.ActionAttack] = 30
	windborne1Frames[action.ActionSkill] = 30
	windborne1Frames[action.ActionBurst] = 30
	windborne1Frames[action.ActionDash] = 26
	windborne1Frames[action.ActionJump] = 27
	windborne1Frames[action.ActionSwap] = 26

	windborne2Frames = frames.InitAbilSlice(46) // Lv2 -> W
	windborne2Frames[action.ActionAttack] = 38
	windborne2Frames[action.ActionSkill] = 38
	windborne2Frames[action.ActionBurst] = 38
	windborne2Frames[action.ActionDash] = 32
	windborne2Frames[action.ActionJump] = 33
	windborne2Frames[action.ActionSwap] = 32

	windborne3Frames = frames.InitAbilSlice(80) // Lv3 -> W
	windborne3Frames[action.ActionAttack] = 70
	windborne3Frames[action.ActionSkill] = 70
	windborne3Frames[action.ActionBurst] = 70
	windborne3Frames[action.ActionDash] = 62
	windborne3Frames[action.ActionJump] = 63
	windborne3Frames[action.ActionSwap] = 62
}

// Calls forth Spirit Blades passed down through generations of the Vila to deal AoE Anemo DMG,
// then switches to the Armed for Action mode and gains 2 stacks of Sword Essence.
//
// While Armed for Action, Vesna can consume Sword Essence to unleash the special Elemental Skill
// Windborne Sword instead.
func (c *char) Skill(p map[string]int) (action.Info, error) {
	if c.c6TransposeReady() {
		return c.c6Transpose(), nil
	}
	if c.useWindborne() {
		return c.windborne(), nil
	}

	ai := info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       "The Art of Victory",
		AttackTag:  attacks.AttackTagElementalArt,
		ICDTag:     attacks.ICDTagElementalArt,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypeDefault,
		Element:    attributes.Anemo,
		Durability: 25,
		Mult:       skill[c.TalentLvlSkill()],
	}
	ap := combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 5)
	c.Core.QueueAttack(ai, ap, skillHitmark, skillHitmark, c.skillParticleCB)

	// A1 stacks are cleared when The Art of Victory is used; C2 then refills them on entering
	// Armed for Action
	c.a1Clear("used The Art of Victory")
	c.enterArmed()

	c.SetCDWithDelay(action.ActionSkill, skillCD, skillHitmark)

	return action.Info{
		Frames:          frames.NewAbilFunc(skillFrames),
		AnimationLength: skillFrames[action.InvalidAction],
		CanQueueAfter:   skillFrames[action.ActionDash], // earliest cancel
		State:           action.SkillState,
	}, nil
}

func (c *char) armed() bool {
	return c.StatusIsActive(armedKey)
}

func (c *char) essence() float64 {
	return float64(c.essencePts) / essencePerStack
}

func (c *char) addEssence(pts int) {
	c.essencePts = min(c.essencePts+pts, maxEssence)
}

func (c *char) maxLv3Uses() int {
	return maxLv3Uses + c.c1ExtraLv3()
}

// Windborne Sword replaces the skill while Armed for Action, until the last Lv. 3 use (the mode
// ends right after it).
func (c *char) useWindborne() bool {
	return c.armed() && c.lv3Uses < c.maxLv3Uses()
}

func (c *char) nextWindborneLevel() int {
	return min(c.windborneUses+1, 3)
}

func (c *char) windborneFree() bool {
	return c.nextWindborneLevel() == 3 && c.c1FreeLv3Available()
}

func (c *char) windborneAffordable() bool {
	return c.essencePts >= essencePerStack || c.windborneFree()
}

func (c *char) enterArmed() {
	src := c.Core.F
	c.armedSrc = src
	c.windborneUses = 0
	c.lv3Uses = 0
	c.c1FreeUsed = false
	c.addEssence(skillEssence)
	c.AddStatus(armedKey, armedDuration, true)
	c.c2OnArmed()

	c.logEvent("vesna entered Armed for Action").
		Write("sword_essence", c.essence())

	c.QueueCharTask(func() { c.armedExpiryCheck(src) }, armedDuration)
}

// the status is hitlag-extended, so the expiry is re-checked until it has really run out
func (c *char) armedExpiryCheck(src int) {
	if c.armedSrc != src {
		return
	}
	if d := c.StatusDuration(armedKey); d > 0 {
		c.QueueCharTask(func() { c.armedExpiryCheck(src) }, d)
		return
	}
	c.exitArmed("duration ended")
}

// Exiting clears all remaining Sword Essence.
func (c *char) exitArmed(reason string) {
	c.armedSrc = -1
	c.DeleteStatus(armedKey)
	c.essencePts = 0
	c.logEvent("vesna exited Armed for Action").Write("reason", reason)
}

// Each use of Windborne Sword in the same instance of Armed for Action increases its level from
// Lv. 1 to Lv. 3 max. Lv. 2 and Lv. 3 also summon Spirit Blades. Vesna exits the mode after using
// Windborne Sword at Lv. 3 three times (C1: four).
func (c *char) windborne() action.Info {
	level := c.nextWindborneLevel()
	free := c.windborneFree()
	if free {
		c.c1FreeUsed = true
	} else {
		c.essencePts = max(c.essencePts-essencePerStack, 0)
	}
	c.windborneUses++
	if level == 3 {
		c.lv3Uses++
	}

	c.logEvent("vesna windborne sword").
		Write("level", level).
		Write("free", free).
		Write("lv3_uses", c.lv3Uses).
		Write("sword_essence", c.essence())

	// A1: gains a Disciplinary Action stack after using Windborne Sword
	c.a1AddStack()

	var ainfo action.Info
	switch level {
	case 1:
		ainfo = c.windborneLv1()
	case 2:
		ainfo = c.windborneLv2()
	default:
		ainfo = c.windborneLv3()
		c.c6OnLv3()
	}
	return ainfo
}

func (c *char) windborneAttack(abil string, mult float64) info.AttackInfo {
	return info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       abil,
		AttackTag:  attacks.AttackTagElementalArt,
		ICDTag:     attacks.ICDTagElementalArt,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypeSlash,
		Element:    attributes.Anemo,
		Durability: 25,
		Mult:       mult,
	}
}

func (c *char) windborneLv1() action.Info {
	ai := c.windborneAttack("Windborne Sword Lv. 1", windborne1[c.TalentLvlSkill()])
	ap := combat.NewBoxHitOnTarget(c.Core.Combat.Player(), info.Point{Y: -1}, 3.5, 7)
	c.Core.QueueAttack(ai, ap, windborne1Hitmark, windborne1Hitmark, c.windborneParticleCB)

	return action.Info{
		Frames:          frames.NewAbilFunc(windborne1Frames),
		AnimationLength: windborne1Frames[action.InvalidAction],
		CanQueueAfter:   windborne1Frames[action.ActionDash], // earliest cancel
		State:           action.SkillState,
	}
}

func (c *char) windborneLv2() action.Info {
	ai := c.windborneAttack("Windborne Sword Lv. 2", windborne2[c.TalentLvlSkill()])
	ap := combat.NewBoxHitOnTarget(c.Core.Combat.Player(), info.Point{Y: -1}, 4, 8)
	c.Core.QueueAttack(ai, ap, windborne2Hitmark, windborne2Hitmark, c.windborneParticleCB)

	lvl := c.TalentLvlSkill()
	c.QueueCharTask(func() {
		c.spiritBlade("Windborne Sword Lv. 2 Spirit Blade", attacks.AttackTagElementalArt,
			windborne2Blade[lvl], windborne2BladeSSw[lvl],
			combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 4))
	}, windborne2BladeHitmark)

	return action.Info{
		Frames:          frames.NewAbilFunc(windborne2Frames),
		AnimationLength: windborne2Frames[action.InvalidAction],
		CanQueueAfter:   windborne2Frames[action.ActionDash], // earliest cancel
		State:           action.SkillState,
	}
}

func (c *char) windborneLv3() action.Info {
	lvl := c.TalentLvlSkill()
	for i, delay := range windborne3BladeHitmarks {
		cb := c.windborneParticleCB
		if i > 0 {
			cb = nil
		}
		c.QueueCharTask(func() {
			c.spiritBlade("Windborne Sword Lv. 3 Spirit Blade", attacks.AttackTagElementalArt,
				windborne3Blade[lvl], windborne3BladeSSw[lvl],
				combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 3.5), cb)
		}, delay)
	}

	src := c.armedSrc
	last := c.lv3Uses >= c.maxLv3Uses()
	c.QueueCharTask(func() {
		c.spiritBlade("Windborne Sword Lv. 3 Spirit Blade (Final)", attacks.AttackTagElementalArt,
			windborne3Final[lvl], windborne3FinalSSw[lvl],
			combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 5))
		// the mode ends after the last Lv. 3 Windborne Sword has finished
		if last && c.armedSrc == src {
			c.exitArmed("used Lv. 3 Windborne Sword the maximum number of times")
		}
	}, windborne3FinalHitmark)

	return action.Info{
		Frames:          frames.NewAbilFunc(windborne3Frames),
		AnimationLength: windborne3Frames[action.InvalidAction],
		CanQueueAfter:   windborne3Frames[action.ActionDash], // earliest cancel
		State:           action.SkillState,
	}
}

// Spirit Blades deal Anemo DMG; during Radiance: Stellar Swirl they deal their Stellar Swirl
// variant instead, which is Anemo DMG considered Stellar Swirl reaction DMG (no element
// application, ignores DEF). A1 scales both variants by (100% + 10% × Disciplinary Action stacks).
// Radiance is checked when the blade hits.
func (c *char) spiritBlade(abil string, tag attacks.AttackTag, mult, multSSw float64, ap info.AttackPattern, cb ...info.AttackCBFunc) {
	ai := info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       abil,
		AttackTag:  tag,
		ICDTag:     attacks.ICDTagElementalArt,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypeDefault,
		Element:    attributes.Anemo,
		Durability: 25,
		Mult:       mult,
	}
	switch tag {
	case attacks.AttackTagElementalBurst:
		ai.ICDTag = attacks.ICDTagElementalBurst
	case attacks.AttackTagNone:
		ai.ICDTag = attacks.ICDTagNone
	}
	if c.radianceSwirl() {
		ai.Abil += stellarSwirlText
		ai.AttackTag = attacks.AttackTagDirectStellarSwirl
		ai.ICDTag = attacks.ICDTagNone
		ai.Durability = 0
		ai.Mult = multSSw
		ai.IgnoreDefPercent = 1
	}
	ai.Mult *= c.a1SpiritBladeMult()
	c.Core.QueueAttack(ai, ap, 0, 0, cb...)
}

// While Armed for Action, every Normal, Charged and Plunging Attack hit summons a wind pinion that
// attacks the opponent at the same time and regenerates Sword Essence. One pinion per attack
// instance (not per enemy hit); no extra ICD.
func (c *char) pinionCB() info.AttackCBFunc {
	done := false
	return func(a info.AttackCB) {
		if done {
			return
		}
		if a.Target.Type() != info.TargettableEnemy {
			return
		}
		if !c.armed() {
			return
		}
		done = true
		c.summonPinion()
	}
}

// estimate: pinion hits use their own Anemo skill ICD tag (standard 3-hit / 2.5s rule) so they
// don't eat into the ICD of the skill and Windborne Sword hits.
func (c *char) summonPinion() {
	ai := info.AttackInfo{
		ActorIndex:   c.Index(),
		Abil:         "Wind Pinion",
		AttackTag:    attacks.AttackTagElementalArt,
		ICDTag:       attacks.ICDTagElementalArtAnemo,
		ICDGroup:     attacks.ICDGroupDefault,
		StrikeType:   attacks.StrikeTypeDefault,
		Element:      attributes.Anemo,
		Durability:   25,
		Mult:         pinion[c.TalentLvlSkill()],
		IsDeployable: true,
	}
	ap := combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 1.5)
	c.Core.QueueAttack(ai, ap, pinionDelay, pinionDelay)
	c.addEssence(pinionEssence)
}

func (c *char) skillParticleCB(a info.AttackCB) {
	if a.Target.Type() != info.TargettableEnemy {
		return
	}
	if c.StatusIsActive(particleICDKey) {
		return
	}
	c.AddStatus(particleICDKey, skillParticleICD, true)
	c.Core.QueueParticle(c.Base.Key.String(), skillParticles, attributes.Anemo, c.ParticleDelay)
}

func (c *char) windborneParticleCB(a info.AttackCB) {
	if a.Target.Type() != info.TargettableEnemy {
		return
	}
	if c.StatusIsActive(windborneParticleICDKey) {
		return
	}
	c.AddStatus(windborneParticleICDKey, windborneParticleICD, true)
	c.Core.QueueParticle(c.Base.Key.String(), windborneParticles, attributes.Anemo, c.ParticleDelay)
}
