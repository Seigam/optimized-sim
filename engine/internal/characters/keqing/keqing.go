package keqing

import (
	tmpl "github.com/genshinsim/gcsim/internal/template/character"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/osim/betakit"
)

type char struct {
	*tmpl.Character
	a4buff []float64
	c4buff []float64
	c6buff []float64

	// osim: GI 7.4 beta kit (beta.go), profile param beta=1; false = live kit
	beta           bool
	accord         bool      // Enlightenment Accord (beta kit only; set in Init)
	c1Thunderbrand []float64 // beta C1: Electro DMG +15%
	c4Thunderbrand []float64 // beta C4: Normal/Charged Attack DMG +20%
	c4Accord       []float64 // beta C4 Accord: Enlightened members' Skill/Burst DMG +20%
}

func NewChar(s *core.Core, w *character.CharWrapper, p info.CharacterProfile) error {
	c := char{}
	c.Character = tmpl.NewWithWrapper(s, w)

	// osim: beta kit
	beta, err := betakit.Selected(keys.Keqing, p.Params)
	if err != nil {
		return err
	}
	c.beta = beta

	c.EnergyMax = 40
	c.NormalHitNum = normalHitNum
	c.BurstCon = 3
	c.SkillCon = 5

	w.Character = &c

	return nil
}

func (c *char) Init() error {
	c.a4buff = make([]float64, attributes.EndStatType)
	c.a4buff[attributes.CR] = 0.15
	c.a4buff[attributes.ER] = 0.15
	if c.beta { // osim: beta kit A4 EM +80
		c.a4buff[attributes.EM] = betaA4EM
	}

	if c.ConsOn(4) {
		c.c4buff = make([]float64, attributes.EndStatType)
		c.c4buff[attributes.ATKP] = 0.25
		c.c4()
	}
	if c.ConsOn(6) {
		c.c6buff = make([]float64, attributes.EndStatType)
		c.c6buff[attributes.ElectroP] = 0.06
		if c.beta { // osim: beta kit C6 CRIT DMG +6%
			c.c6buff[attributes.CD] = betaC6CritDMG
		}
	}
	if c.beta { // osim: beta kit
		c.betaInit()
	}
	return nil
}

// osim: gcsl fields of the beta kit (.keqing.beta, .keqing.thunderbrand)
func (c *char) Condition(fields []string) (any, error) {
	if len(fields) > 0 {
		if v, ok := c.betaCondition(fields[0]); ok {
			return v, nil
		}
	}
	return c.Character.Condition(fields)
}

func (c *char) ActionReady(a action.Action, p map[string]int) (bool, action.Failure) {
	// check if stiletto is on-field
	if a == action.ActionSkill && c.Core.Status.Duration(stilettoKey) > 0 {
		return true, action.NoFailure
	}
	return c.Character.ActionReady(a, p)
}

func (c *char) ActionStam(a action.Action, p map[string]int) float64 {
	if a == action.ActionCharge {
		return 25
	}
	return c.Character.ActionStam(a, p)
}

func (c *char) AnimationStartDelay(k info.AnimationDelayKey) int {
	if k == info.AnimationXingqiuN0StartDelay {
		return 8
	}
	return c.Character.AnimationStartDelay(k)
}
