package vesna

import (
	"fmt"

	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

// estimated: no frame count yet. Hitmarks, cancels, hitlag and hitboxes are guesses modelled on
// other 5* sword users (Odette, Kazuha, Alhaitham, Chiori), stretched to a 6-hit string whose
// 3rd hit strikes twice.
var (
	attackFrames          [][]int
	attackHitmarks        = [][]int{{12}, {11}, {14, 24}, {15}, {16}, {24}}
	attackHitlagHaltFrame = [][]float64{{0.03}, {0.03}, {0, 0.03}, {0.03}, {0.03}, {0.06}}
	attackDefHalt         = [][]bool{{true}, {true}, {false, true}, {true}, {true}, {true}}
	attackHitboxes        = []float64{2, 2, 2.2, 2.2, 2.4, 2.8}
	attackOffsets         = []float64{0.5, 0.5, 0.4, 0.5, 0.5, 0.6}
)

const normalHitNum = 6

func init() {
	// estimated: no frame count yet
	attackFrames = make([][]int, normalHitNum)

	attackFrames[0] = frames.InitNormalCancelSlice(attackHitmarks[0][0], 26) // N1 -> W
	attackFrames[0][action.ActionAttack] = 19                                // N1 -> N2
	attackFrames[0][action.ActionCharge] = 24                                // N1 -> CA

	attackFrames[1] = frames.InitNormalCancelSlice(attackHitmarks[1][0], 28) // N2 -> W
	attackFrames[1][action.ActionAttack] = 20                                // N2 -> N3
	attackFrames[1][action.ActionCharge] = 24                                // N2 -> CA

	attackFrames[2] = frames.InitNormalCancelSlice(attackHitmarks[2][1], 44) // N3 -> W
	attackFrames[2][action.ActionAttack] = 36                                // N3 -> N4
	attackFrames[2][action.ActionCharge] = 38                                // N3 -> CA

	attackFrames[3] = frames.InitNormalCancelSlice(attackHitmarks[3][0], 36) // N4 -> W
	attackFrames[3][action.ActionAttack] = 26                                // N4 -> N5
	attackFrames[3][action.ActionCharge] = 30                                // N4 -> CA

	attackFrames[4] = frames.InitNormalCancelSlice(attackHitmarks[4][0], 40) // N5 -> W
	attackFrames[4][action.ActionAttack] = 30                                // N5 -> N6
	attackFrames[4][action.ActionCharge] = 33                                // N5 -> CA

	attackFrames[5] = frames.InitNormalCancelSlice(attackHitmarks[5][0], 66) // N6 -> W
	attackFrames[5][action.ActionAttack] = 55                                // N6 -> N1
}

// Performs up to 6 consecutive strikes. While Armed for Action every hit deals Anemo DMG (see
// Snapshot) and summons a wind pinion.
func (c *char) Attack(p map[string]int) (action.Info, error) {
	if c.c6TransposeReady() {
		return c.c6Transpose(), nil
	}

	for i, mult := range attack[c.NormalCounter] {
		ai := info.AttackInfo{
			ActorIndex:         c.Index(),
			Abil:               fmt.Sprintf("Normal %v", c.NormalCounter),
			AttackTag:          attacks.AttackTagNormal,
			ICDTag:             attacks.ICDTagNormalAttack,
			ICDGroup:           attacks.ICDGroupDefault,
			StrikeType:         attacks.StrikeTypeSlash,
			Element:            attributes.Physical,
			Durability:         25,
			Mult:               mult[c.TalentLvlAttack()],
			HitlagFactor:       0.01,
			HitlagHaltFrames:   attackHitlagHaltFrame[c.NormalCounter][i] * 60,
			CanBeDefenseHalted: attackDefHalt[c.NormalCounter][i],
		}
		ap := combat.NewCircleHitOnTarget(
			c.Core.Combat.Player(),
			info.Point{Y: attackOffsets[c.NormalCounter]},
			attackHitboxes[c.NormalCounter],
		)
		c.QueueCharTask(func() {
			c.Core.QueueAttack(ai, ap, 0, 0, c.pinionCB())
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
