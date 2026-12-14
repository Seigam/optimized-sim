package pingmo

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

const (
	skillCD = 15 * 60
	// Sub-Space realm duration (skill table, 20 s at every level)
	realmDuration = 20 * 60

	// attack data (user's table, 2026-12-14): the skill's hit generates 5 Hydro particles, once every
	// 12 s; the realm itself generates none. The burst's hit has the same row (burst.go).
	skillParticles      = 5
	skillParticleICDKey = "pingmo-skill-particle-icd"
	particleICD         = 12 * 60

	// attack data: Cylinder R=8.5 H=3.5, 132° in front of Pingmo
	skillRadius   = 8.5
	skillFanAngle = 132
)

// estimated: no frame count yet (a tap skill like Shenhe's / Vesna's estimate)
const skillHitmark = 20

var skillFrames []int

func init() {
	// estimated: no frame count yet
	skillFrames = frames.InitAbilSlice(40) // E -> W
	skillFrames[action.ActionAttack] = 32
	skillFrames[action.ActionSkill] = 32
	skillFrames[action.ActionBurst] = 32
	skillFrames[action.ActionDash] = 26
	skillFrames[action.ActionJump] = 27
	skillFrames[action.ActionSwap] = 30
}

// Sanctifying Strains: deals AoE Hydro DMG and creates the Sub-Space Creation realm (20 s), which
// follows the active character. During it Pingmo creates Enigmas near opponents (enigma.go).
//
// The realm is created when the skill is used, so the skill's own hit can already manifest the
// first Enigma as Mountain Pavilion. Using the skill while a realm exists refreshes the realm's
// duration (an Epiphany keeps its own, burst-started duration).
func (c *char) Skill(p map[string]int) (action.Info, error) {
	ai := info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       "Sanctifying Strains",
		AttackTag:  attacks.AttackTagElementalArt,
		ICDTag:     attacks.ICDTagNone, // attack data: 1U, no ICD
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypeDefault,
		Element:    attributes.Hydro,
		Durability: 25,
		Mult:       skill[c.TalentLvlSkill()],
	}
	ap := combat.NewCircleHitOnTargetFanAngle(c.Core.Combat.Player(), nil, skillRadius, skillFanAngle)
	c.Core.QueueAttack(ai, ap, skillHitmark, skillHitmark, c.particleCB(skillParticleICDKey, skillParticles))

	c.openRealm("skill")

	c.SetCDWithDelay(action.ActionSkill, skillCD, skillHitmark)

	return action.Info{
		Frames:          frames.NewAbilFunc(skillFrames),
		AnimationLength: skillFrames[action.InvalidAction],
		CanQueueAfter:   skillFrames[action.ActionDash], // earliest cancel
		State:           action.SkillState,
	}, nil
}

// particleCB generates count Hydro particles on the first enemy hit, then not again for 12 s (key:
// one cooldown per hit, the skill's and the burst's are separate rows of the attack data).
func (c *char) particleCB(key string, count float64) info.AttackCBFunc {
	return func(a info.AttackCB) {
		if a.Target.Type() != info.TargettableEnemy {
			return
		}
		if c.StatusIsActive(key) {
			return
		}
		c.AddStatus(key, particleICD, true)
		c.Core.QueueParticle(c.Base.Key.String(), count, attributes.Hydro, c.ParticleDelay)
	}
}
