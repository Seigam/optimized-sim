package pingmo

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

var burstFrames []int

const (
	burstCD        = 18 * 60
	burstCleansing = 3

	// attack data (user's table, 2026-12-14; the burst table names this hit "Skill DMG"): 1U, no
	// ICD, Cylinder R=6.7 H=6, 5 Hydro particles once every 12 s (its own cooldown, not the skill's)
	burstRadius         = 6.7
	burstParticles      = 5
	burstParticleICDKey = "pingmo-burst-particle-icd"
)

// estimated: no frame count yet (similar length to Shenhe's burst)
const (
	burstHitmark     = 82
	burstEnergyDrain = 5
)

func init() {
	// estimated: no frame count yet
	burstFrames = frames.InitAbilSlice(105) // Q -> W
	burstFrames[action.ActionAttack] = 100  // Q -> N1
	burstFrames[action.ActionSkill] = 100   // Q -> E
	burstFrames[action.ActionDash] = 84     // Q -> D
	burstFrames[action.ActionJump] = 85     // Q -> J
	burstFrames[action.ActionSwap] = 98     // Q -> Swap
}

// Threefold Heart-Strings: deals AoE Hydro DMG and grants Pingmo 3 Cleansing stacks; creates the
// Sub-Space Epiphany realm or upgrades the current realm and refreshes its duration. Epiphany adds
// the Arbored Zithersong Enigma and turns every manifestation into Vista DMG (enigma.go). The hit
// generates Hydro particles (attack data).
//
// The realm, the Cleansing stacks, A4's Preserved Panorama and C6 start when the burst is used; the
// hit lands later and can manifest an Enigma as Mountain Pavilion (already a Vista).
func (c *char) Burst(p map[string]int) (action.Info, error) {
	ai := info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       "Threefold Heart-Strings",
		AttackTag:  attacks.AttackTagElementalBurst,
		ICDTag:     attacks.ICDTagNone,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypeDefault,
		Element:    attributes.Hydro,
		Durability: 25,
		Mult:       burst[c.TalentLvlBurst()],
	}
	ap := combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, burstRadius)
	c.Core.QueueAttack(ai, ap, burstHitmark, burstHitmark, c.particleCB(burstParticleICDKey, burstParticles))

	c.gainCleansing(burstCleansing, "burst")
	c.openEpiphany()
	c.a4OnBurst()
	c.c6OnBurst()

	c.ConsumeEnergy(burstEnergyDrain)
	c.SetCD(action.ActionBurst, burstCD)

	return action.Info{
		Frames:          frames.NewAbilFunc(burstFrames),
		AnimationLength: burstFrames[action.InvalidAction],
		CanQueueAfter:   burstFrames[action.ActionDash], // earliest cancel
		State:           action.BurstState,
	}, nil
}
