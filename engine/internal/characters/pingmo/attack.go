package pingmo

import (
	"fmt"

	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

// estimated: no frame count yet. Hitmarks, cancels, hitlag and offsets are modelled on Raiden
// Shogun's polearm string (5 hits, gcsim's counted frames), with the 3rd hit split into three
// strikes 7-8 frames apart. Hitbox sizes are the attack data (user's table, 2026-12-14): N1 Box
// X=3 Z=4, N2 Box X=2 Z=4, N3 Cylinder R=2.5, N4 Box X=2 Z=4, N5 Cylinder R=3 — {width, length}
// is a box, {radius} a circle.
var (
	attackFrames          [][]int
	attackHitmarks        = [][]int{{14}, {11}, {12, 19, 27}, {16}, {31}}
	attackHitlagHaltFrame = [][]float64{{0.02}, {0.02}, {0, 0, 0.02}, {0.02}, {0.04}}
	attackDefHalt         = [][]bool{{true}, {true}, {false, false, true}, {true}, {true}}
	attackHitboxes        = [][]float64{{3, 4}, {2, 4}, {2.5}, {2, 4}, {3}}
	attackOffsets         = []float64{0.5, 0.5, 0.5, 0.5, 0.3}
)

const normalHitNum = 5

func init() {
	// estimated: no frame count yet
	attackFrames = make([][]int, normalHitNum)

	attackFrames[0] = frames.InitNormalCancelSlice(attackHitmarks[0][0], 24) // N1 -> W
	attackFrames[0][action.ActionAttack] = 18                                // N1 -> N2

	attackFrames[1] = frames.InitNormalCancelSlice(attackHitmarks[1][0], 26) // N2 -> W
	attackFrames[1][action.ActionAttack] = 15                                // N2 -> N3

	attackFrames[2] = frames.InitNormalCancelSlice(attackHitmarks[2][2], 46) // N3 -> W
	attackFrames[2][action.ActionAttack] = 37                                // N3 -> N4

	attackFrames[3] = frames.InitNormalCancelSlice(attackHitmarks[3][0], 36) // N4 -> W
	attackFrames[3][action.ActionAttack] = 28                                // N4 -> N5

	attackFrames[4] = frames.InitNormalCancelSlice(attackHitmarks[4][0], 55) // N5 -> W
}

// Performs up to 5 consecutive strikes (the 3rd strikes three times). C6: Hydro infusion after the
// burst (cons.go).
func (c *char) Attack(p map[string]int) (action.Info, error) {
	for i, mult := range attack[c.NormalCounter] {
		ai := info.AttackInfo{
			ActorIndex:         c.Index(),
			Abil:               fmt.Sprintf("Normal %v", c.NormalCounter),
			AttackTag:          attacks.AttackTagNormal,
			ICDTag:             attacks.ICDTagNormalAttack,
			ICDGroup:           attacks.ICDGroupDefault,
			StrikeType:         attacks.StrikeTypeSpear,
			Element:            attributes.Physical,
			Durability:         25,
			Mult:               mult[c.TalentLvlAttack()],
			HitlagFactor:       0.01,
			HitlagHaltFrames:   attackHitlagHaltFrame[c.NormalCounter][i] * 60,
			CanBeDefenseHalted: attackDefHalt[c.NormalCounter][i],
		}
		box := attackHitboxes[c.NormalCounter]
		offset := info.Point{Y: attackOffsets[c.NormalCounter]}
		ap := combat.NewCircleHitOnTarget(c.Core.Combat.Player(), offset, box[0])
		if len(box) == 2 {
			ap = combat.NewBoxHitOnTarget(c.Core.Combat.Player(), offset, box[0], box[1])
		}
		c.QueueCharTask(func() {
			c.Core.QueueAttack(ai, ap, 0, 0)
		}, attackHitmarks[c.NormalCounter][i])
	}

	defer c.AdvanceNormalIndex()

	return action.Info{
		Frames:          frames.NewAttackFunc(c.Character, attackFrames),
		AnimationLength: attackFrames[c.NormalCounter][action.InvalidAction],
		CanQueueAfter:   attackHitmarks[c.NormalCounter][len(attackHitmarks[c.NormalCounter])-1],
		State:           action.NormalAttackState,
	}, nil
}
