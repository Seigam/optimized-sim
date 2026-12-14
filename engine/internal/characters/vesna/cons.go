package vesna

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

const (
	c1Key       = "vesna-c1"
	c2Key       = "vesna-c2"
	c6Key       = "vesna-c6"
	c6WindowKey = "vesna-c6-transpose"

	c6WindowDuration = 5 * 60
	c6Elevation      = 0.2

	// estimated: no frame count yet
	c6TransposeHitmark      = 18
	c6TransposeBladeHitmark = 32
)

var c6TransposeFrames []int

func init() {
	// estimated: no frame count yet
	c6TransposeFrames = frames.InitAbilSlice(50) // Transpose -> W
	c6TransposeFrames[action.ActionAttack] = 42
	c6TransposeFrames[action.ActionSkill] = 42
	c6TransposeFrames[action.ActionBurst] = 42
	c6TransposeFrames[action.ActionDash] = 36
	c6TransposeFrames[action.ActionJump] = 37
	c6TransposeFrames[action.ActionSwap] = 36
}

// C1 Winter's Farewell Feast
// When in the Armed for Action mode, Vesna can unleash Windborne Sword at the highest level 4 times
// instead of 3. Also, each time she enters the Armed for Action mode, she will not consume Sword
// Essence the first time she uses Windborne Sword at the highest level.
// Additionally, Vesna deals 20% increased Stellar Swirl reaction DMG when in the Armed for Action
// mode.
func (c *char) c1ExtraLv3() int {
	if !c.ConsOn(1) {
		return 0
	}
	return 1
}

func (c *char) c1FreeLv3Available() bool {
	return c.ConsOn(1) && !c.c1FreeUsed
}

func (c *char) c1Init() {
	if !c.ConsOn(1) {
		return
	}
	c.AddReactBonusMod(character.ReactBonusMod{
		Base: modifier.NewBase(c1Key, -1),
		Amount: func(ai info.AttackInfo) float64 {
			switch ai.AttackTag {
			case attacks.AttackTagDirectStellarSwirl, attacks.AttackTagReactionStellarSwirl:
			default:
				return 0
			}
			if !c.armed() {
				return 0
			}
			return 0.2
		},
	})
}

// C2 Kolo of Spring's Arrival
// The Ascension Talent Rite of Spring's Procession is enhanced: Vesna gains the maximum number of
// Disciplinary Action stacks when she enters Armed for Action mode. Vesna's ATK is increased by 40%
// when she has maximum Disciplinary Action stacks.
// You must unlock the Ascension Talent "Rite of Spring's Procession" to gain access to the above
// effects.
func (c *char) c2Init() {
	if !c.ConsOn(2) || c.Base.Ascension < 1 {
		return
	}
	c.c2Buff = make([]float64, attributes.EndStatType)
	c.c2Buff[attributes.ATKP] = 0.4
	c.AddStatMod(character.StatMod{
		Base:         modifier.NewBase(c2Key, -1),
		AffectedStat: attributes.ATKP,
		Amount: func() []float64 {
			if c.a1Count() < a1MaxStacks {
				return nil
			}
			return c.c2Buff
		},
	})
}

func (c *char) c2OnArmed() {
	if !c.ConsOn(2) {
		return
	}
	c.a1Fill()
}

// C4 Glory to Our Forebears
// The Ascension Talent Truth Prevails is enhanced: Its ATK and Elemental Mastery bonuses increase
// to 3 times their original values.
func (c *char) c4A4Mult() float64 {
	if !c.ConsOn(4) {
		return 1
	}
	return 3
}

// C6 Unwavering Ardor
// Tapping on Normal Attack or Elemental Skill in the 5s after Vesna uses Windborne Sword at its
// highest level will unleash the secret Vila ability Windborne Sword: Transpose, dealing Anemo DMG
// at 150% of Vesna's ATK as well as summoning Spirit Blades which deal an additional instance of
// Anemo DMG at 200% of Vesna's ATK. If Vesna is in the Armed for Action mode, she will also summon
// a wind pinion to perform Coordinated Attacks against opponents.
// Additionally, Vesna's Stellar Swirl reaction DMG dealt is elevated by 20%.
func (c *char) c6Init() {
	if !c.ConsOn(6) {
		return
	}

	// direct Stellar Swirl hits by Vesna
	c.Core.Events.Subscribe(event.OnApplyAttack, func(args ...any) {
		atk := args[0].(*info.AttackEvent)
		if atk.Info.ActorIndex != c.Index() {
			return
		}
		// the reaction attack itself is not elevated here: its contributions already were
		if atk.Info.AttackTag != attacks.AttackTagDirectStellarSwirl {
			return
		}
		atk.Info.Elevation += c6Elevation
	}, c6Key)

	// Vesna's contribution to Stellar Swirl reactions
	c.Core.Events.Subscribe(event.OnSpecialReactionAttack, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.ActorIndex != c.Index() {
			return
		}
		if atk.Info.AttackTag != attacks.AttackTagReactionStellarSwirl {
			return
		}
		atk.Info.Elevation += c6Elevation
	}, c6Key+"-reaction")
}

func (c *char) c6OnLv3() {
	if !c.ConsOn(6) {
		return
	}
	c.AddStatus(c6WindowKey, c6WindowDuration, true)
}

func (c *char) c6TransposeReady() bool {
	return c.ConsOn(6) && c.StatusIsActive(c6WindowKey)
}

// Transpose has no talent type (GO lists it as plain elemental DMG), so its hits use
// AttackTagNone and are not boosted by skill DMG bonuses.
func (c *char) c6Transpose() action.Info {
	c.DeleteStatus(c6WindowKey)
	c.logEvent("vesna windborne sword: transpose")

	ai := info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       "Windborne Sword: Transpose (C6)",
		AttackTag:  attacks.AttackTagNone,
		ICDTag:     attacks.ICDTagNone,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypeSlash,
		Element:    attributes.Anemo,
		Durability: 25,
		Mult:       1.5,
	}
	ap := combat.NewBoxHitOnTarget(c.Core.Combat.Player(), info.Point{Y: -1}, 4, 8)
	c.QueueCharTask(func() {
		c.Core.QueueAttack(ai, ap, 0, 0)
		if c.armed() {
			c.summonPinion()
		}
	}, c6TransposeHitmark)

	c.QueueCharTask(func() {
		c.spiritBlade("Windborne Sword: Transpose Spirit Blade (C6)", attacks.AttackTagNone, 2, 2,
			combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 4))
	}, c6TransposeBladeHitmark)

	return action.Info{
		Frames:          frames.NewAbilFunc(c6TransposeFrames),
		AnimationLength: c6TransposeFrames[action.InvalidAction],
		CanQueueAfter:   c6TransposeFrames[action.ActionDash], // earliest cancel
		State:           action.SkillState,
	}
}
