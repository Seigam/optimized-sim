package vesna

import (
	tmpl "github.com/genshinsim/gcsim/internal/template/character"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
)

type char struct {
	*tmpl.Character

	// Armed for Action instance; changes every time Vesna enters the mode so that stale
	// expiry tasks can be ignored
	armedSrc int
	// Sword Essence in sixths (a wind pinion regenerates 1/6 of an Essence)
	essencePts int
	// Windborne Sword uses in the current Armed for Action instance
	windborneUses int
	// Lv. 3 Windborne Sword uses in the current Armed for Action instance
	lv3Uses int
	// C1: the free Lv. 3 Windborne Sword of the current Armed for Action instance was used
	c1FreeUsed bool

	// A1 Disciplinary Action stacks: expiry frame of every stack
	a1Stacks []int

	a4Buff []float64
	c2Buff []float64
}

func NewChar(s *core.Core, w *character.CharWrapper, _ info.CharacterProfile) error {
	c := char{}
	c.Character = tmpl.NewWithWrapper(s, w)

	c.EnergyMax = 60
	c.NormalHitNum = normalHitNum
	c.SkillCon = 3
	c.BurstCon = 5

	c.armedSrc = -1

	w.Character = &c

	return nil
}

func (c *char) Init() error {
	c.stellarInit()
	c.onExitField()
	c.a4Init()
	c.c1Init()
	c.c2Init()
	c.c6Init()
	return nil
}

// A1 stacks are cleared when Vesna leaves the field.
func (c *char) onExitField() {
	c.Core.Events.Subscribe(event.OnCharacterSwap, func(args ...any) {
		prev := args[0].(int)
		if prev != c.Index() {
			return
		}
		c.a1Clear("left the field")
	}, "vesna-exit")
}

// While Armed for Action, Normal, Charged and Plunging Attacks deal Anemo DMG that cannot be
// overridden by another elemental infusion.
func (c *char) Snapshot(ai *info.AttackInfo) info.Snapshot {
	ds := c.Character.Snapshot(ai)
	if !c.armed() {
		return ds
	}
	switch ai.AttackTag {
	case attacks.AttackTagNormal, attacks.AttackTagExtra, attacks.AttackTagPlunge:
		ai.Element = attributes.Anemo
	}
	return ds
}

func (c *char) Condition(fields []string) (any, error) {
	switch fields[0] {
	case "armed":
		return c.armed(), nil
	case "sword-essence":
		return c.essence(), nil
	case "windborne-level":
		if !c.useWindborne() {
			return 0, nil
		}
		return c.nextWindborneLevel(), nil
	case "windborne-lv3-left":
		if !c.armed() {
			return 0, nil
		}
		return max(c.maxLv3Uses()-c.lv3Uses, 0), nil
	case "disciplinary-stacks":
		return c.a1Count(), nil
	case "transpose":
		return c.c6TransposeReady(), nil
	default:
		return c.Character.Condition(fields)
	}
}

func (c *char) ActionReady(a action.Action, p map[string]int) (bool, action.Failure) {
	if a == action.ActionSkill {
		if c.c6TransposeReady() {
			return true, action.NoFailure
		}
		if c.useWindborne() {
			if c.windborneAffordable() {
				return true, action.NoFailure
			}
			return false, action.SkillCD
		}
	}
	return c.Character.ActionReady(a, p)
}

func (c *char) logEvent(msg string) glog.Event {
	return c.Core.Log.NewEvent(msg, glog.LogCharacterEvent, c.Index())
}
