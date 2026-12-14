package vesna

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

var chargeFrames []int

// estimated: no frame count yet (single trample hit, modelled on other sword charged attacks)
const chargeHitmark = 22

func init() {
	// estimated: no frame count yet
	chargeFrames = frames.InitAbilSlice(52) // CA -> W
	chargeFrames[action.ActionAttack] = 48  // CA -> N1
	chargeFrames[action.ActionSkill] = 34   // CA -> E
	chargeFrames[action.ActionBurst] = 34   // CA -> Q
	chargeFrames[action.ActionDash] = chargeHitmark
	chargeFrames[action.ActionJump] = chargeHitmark
	chargeFrames[action.ActionSwap] = 32
}

// Consumes a certain amount of Stamina (20, the template's sword default) to trample opponents in
// front of her. While Armed for Action it deals Anemo DMG and summons a wind pinion.
func (c *char) ChargeAttack(p map[string]int) (action.Info, error) {
	ai := info.AttackInfo{
		ActorIndex:         c.Index(),
		Abil:               "Charge",
		AttackTag:          attacks.AttackTagExtra,
		ICDTag:             attacks.ICDTagExtraAttack,
		ICDGroup:           attacks.ICDGroupDefault,
		StrikeType:         attacks.StrikeTypeBlunt,
		PoiseDMG:           60,
		Element:            attributes.Physical,
		Durability:         25,
		Mult:               charge[c.TalentLvlAttack()],
		HitlagFactor:       0.01,
		HitlagHaltFrames:   0.06 * 60,
		CanBeDefenseHalted: true,
	}

	ap := combat.NewCircleHitOnTarget(c.Core.Combat.Player(), info.Point{Y: 1}, 2.8)
	c.QueueCharTask(func() {
		c.Core.QueueAttack(ai, ap, 0, 0, c.pinionCB())
	}, chargeHitmark)

	return action.Info{
		Frames:          frames.NewAbilFunc(chargeFrames),
		AnimationLength: chargeFrames[action.InvalidAction],
		CanQueueAfter:   chargeHitmark,
		State:           action.ChargeAttackState,
	}, nil
}
