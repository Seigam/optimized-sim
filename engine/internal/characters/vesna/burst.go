package vesna

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/combat"
)

var burstFrames []int

// estimated: no frame count yet
const (
	burstHitmark     = 84
	burstEnergyDrain = 6
	burstCD          = 15 * 60
)

func init() {
	// estimated: no frame count yet (similar length to other 5* sword bursts)
	burstFrames = frames.InitAbilSlice(110) // Q -> W
	burstFrames[action.ActionAttack] = 96   // Q -> N1
	burstFrames[action.ActionSkill] = 95    // Q -> E
	burstFrames[action.ActionDash] = 95     // Q -> D
	burstFrames[action.ActionJump] = 96     // Q -> J
	burstFrames[action.ActionSwap] = 94     // Q -> Swap
}

// Summons multiple Spirit Blades, dealing AoE Anemo DMG (Stellar Swirl DMG during Radiance:
// Stellar Swirl). Also gains a stack of Sword Essence.
func (c *char) Burst(p map[string]int) (action.Info, error) {
	lvl := c.TalentLvlBurst()
	c.QueueCharTask(func() {
		c.spiritBlade("For the Tsaritsa! Spirit Blades", attacks.AttackTagElementalBurst,
			burst[lvl], burstSSw[lvl],
			combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 8))
	}, burstHitmark)

	// Sword Essence and the A1 stack are gained when the burst is cast; Essence gained outside of
	// Armed for Action is kept until the mode is entered (and is only cleared on exiting it)
	c.addEssence(essencePerStack)
	c.a1AddStack()

	c.ConsumeEnergy(burstEnergyDrain)
	c.SetCD(action.ActionBurst, burstCD)

	return action.Info{
		Frames:          frames.NewAbilFunc(burstFrames),
		AnimationLength: burstFrames[action.InvalidAction],
		CanQueueAfter:   burstFrames[action.ActionSwap], // earliest cancel
		State:           action.BurstState,
	}, nil
}
