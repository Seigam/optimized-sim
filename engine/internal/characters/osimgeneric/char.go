package osimgeneric

import (
	"errors"
	"math"

	"github.com/genshinsim/gcsim/internal/frames"
	tmpl "github.com/genshinsim/gcsim/internal/template/character"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
)

type char struct {
	*tmpl.Character
	r *resolved
}

// NewChar is registered for every reserved key.
func NewChar(s *core.Core, w *character.CharWrapper, _ info.CharacterProfile) error {
	r, err := lookup(w.Base.Key)
	if err != nil {
		return err
	}
	c := char{r: r}
	c.Character = tmpl.NewWithWrapper(s, w)

	c.EnergyMax = r.def.EnergyCost
	c.NormalHitNum = len(r.normal)
	c.SkillCon = 3
	c.BurstCon = 5

	w.Character = &c
	return nil
}

func (c *char) Init() error {
	if c.Core.Flags.LogDebug {
		c.Core.Log.NewEvent("osim custom character", glog.LogCharacterEvent, c.Index()).
			Write("id", c.r.def.ID).
			Write("name", c.r.def.Name).
			Write("template", c.r.def.Template.String()).
			Write("template_frames", c.r.probeError)
	}
	if ApplyPassiveBuff == nil {
		return nil
	}
	for _, p := range c.r.def.Passives {
		if p.BuffID == "" || c.Base.Cons < p.MinCons() {
			continue
		}
		if err := ApplyPassiveBuff(c.Core, p.BuffID, c.Index()); err != nil {
			return err
		}
	}
	return nil
}

func (c *char) actionInfo(d *actionData, state action.AnimationState, atkspd bool) action.Info {
	t := d.frames
	f := func(next action.Action) int { return t.next[next] }
	if atkspd {
		spd := c.Stat(attributes.AtkSpd)
		if spd != 0 {
			f = func(next action.Action) int { return frames.AtkSpdAdjust(t.next[next], spd) }
		}
	}
	return action.Info{
		Frames:          f,
		AnimationLength: t.anim,
		CanQueueAfter:   t.canQueue,
		State:           state,
	}
}

func defaultRadius(tag attacks.AttackTag) float64 {
	switch tag {
	case attacks.AttackTagNormal, attacks.AttackTagExtra:
		return 2
	case attacks.AttackTagPlunge:
		return 3
	default:
		return 5
	}
}

func (c *char) melee() bool {
	switch c.Weapon.Class {
	case info.WeaponClassSword, info.WeaponClassClaymore, info.WeaponClassSpear:
		return true
	}
	return false
}

// queueHits schedules every hit of an action. Hits of normal, charged and plunging attacks run
// on the character's clock (they move with hitlag); skill and burst hits run on the core's.
func (c *char) queueHits(hits []Hit, tag attacks.AttackTag, talent int, charTask bool, cb info.AttackCBFunc) {
	for i := range hits {
		h := &hits[i]
		ai := info.AttackInfo{
			ActorIndex: c.Index(),
			Abil:       h.Name,
			AttackTag:  tag,
			ICDTag:     h.ICDTag,
			ICDGroup:   h.ICDGroup,
			StrikeType: h.StrikeType,
			Element:    h.Element,
			Durability: h.Durability,
		}
		if len(h.Scaling) > 0 {
			main := h.Scaling[0]
			ai.Mult = main.At(talent)
			switch main.Stat {
			case ScaleHP:
				ai.UseHP = true
			case ScaleDEF:
				ai.UseDef = true
			case ScaleEM:
				ai.UseEM = true
			}
		}
		if c.melee() && (tag == attacks.AttackTagNormal || tag == attacks.AttackTagExtra) {
			ai.HitlagFactor = 0.01
			ai.HitlagHaltFrames = 0.03 * 60
			ai.CanBeDefenseHalted = true
		}
		if tag == attacks.AttackTagElementalArt || tag == attacks.AttackTagElementalBurst {
			ai.IsDeployable = true
		}
		radius := h.Radius
		if radius <= 0 {
			radius = defaultRadius(tag)
		}
		extra := h.Scaling
		if len(extra) > 0 {
			extra = extra[1:]
		}
		for n := 0; n < max(h.Count, 1); n++ {
			delay := h.HitFrame + n*h.Interval
			fire := func() {
				a := ai
				for _, s := range extra {
					a.FlatDmg += c.scalingStat(s.Stat) * s.At(talent)
				}
				ap := combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, radius)
				c.Core.QueueAttack(a, ap, 0, 0, cb)
			}
			if delay <= 0 {
				fire()
				continue
			}
			if charTask {
				c.QueueCharTask(fire, delay)
			} else {
				c.Core.Tasks.Add(fire, delay)
			}
		}
	}
}

func (c *char) scalingStat(s ScalingStat) float64 {
	switch s {
	case ScaleHP:
		return c.MaxHP()
	case ScaleDEF:
		return c.TotalDef(false)
	case ScaleEM:
		return c.Stat(attributes.EM)
	default:
		return c.TotalAtk()
	}
}

func (c *char) Attack(_ map[string]int) (action.Info, error) {
	n := c.NormalCounter
	if n < 0 || n >= len(c.r.normal) {
		n = 0
		c.NormalCounter = 0
	}
	d := &c.r.normal[n]
	c.queueHits(d.hits, attacks.AttackTagNormal, c.TalentLvlAttack(), true, nil)
	defer c.AdvanceNormalIndex()
	return c.actionInfo(d, action.NormalAttackState, true), nil
}

func (c *char) ChargeAttack(_ map[string]int) (action.Info, error) {
	c.queueHits(c.r.charge.hits, attacks.AttackTagExtra, c.TalentLvlAttack(), true, nil)
	return c.actionInfo(&c.r.charge, action.ChargeAttackState, false), nil
}

// Aimed is the bow charged shot: it uses the charged attack hits and frames.
func (c *char) Aimed(p map[string]int) (action.Info, error) {
	if c.Weapon.Class != info.WeaponClassBow {
		return c.Character.Aimed(p)
	}
	c.queueHits(c.r.charge.hits, attacks.AttackTagExtra, c.TalentLvlAttack(), false, nil)
	return c.actionInfo(&c.r.charge, action.AimState, false), nil
}

var errNotAirborne = errors.New("plunge can only be used while airborne")

func (c *char) plunge(p map[string]int, d *actionData) (action.Info, error) {
	defer c.Core.Player.SetAirborne(player.Grounded)
	if c.Core.Player.Airborne() == player.Grounded {
		return action.Info{}, errNotAirborne
	}
	if p["collision"] > 0 {
		c.queueHits(c.r.collision, attacks.AttackTagPlunge, c.TalentLvlAttack(), false, nil)
	}
	c.queueHits(d.hits, attacks.AttackTagPlunge, c.TalentLvlAttack(), false, nil)
	return c.actionInfo(d, action.PlungeAttackState, false), nil
}

func (c *char) LowPlungeAttack(p map[string]int) (action.Info, error) {
	return c.plunge(p, &c.r.low)
}

func (c *char) HighPlungeAttack(p map[string]int) (action.Info, error) {
	return c.plunge(p, &c.r.high)
}

const particleICDKey = "osim-custom-particle-icd"

func (c *char) particles() {
	n := c.r.def.ParticleCount
	if n <= 0 {
		return
	}
	whole, frac := math.Modf(n)
	if frac > 0 && c.Core.Rand.Float64() < frac {
		whole++
	}
	if whole <= 0 {
		return
	}
	ele := c.r.def.ParticleElement
	if ele == attributes.NoElement {
		ele = c.Base.Element
	}
	c.Core.QueueParticle(c.Base.Key.String(), whole, ele, c.ParticleDelay)
}

func (c *char) Skill(_ map[string]int) (action.Info, error) {
	d := &c.r.skill
	if len(d.hits) == 0 {
		// no damage: particles come at the end of the cast
		c.Core.Tasks.Add(c.particles, d.frames.canQueue)
	} else {
		done := false
		cb := func(a info.AttackCB) {
			if done || a.Target.Type() != info.TargettableEnemy {
				return
			}
			if c.StatusIsActive(particleICDKey) {
				return
			}
			done = true
			c.AddStatus(particleICDKey, 60, false)
			c.particles()
		}
		c.queueHits(d.hits, attacks.AttackTagElementalArt, c.TalentLvlSkill(), false, cb)
	}
	if c.r.def.SkillCD > 0 {
		c.SetCDWithDelay(action.ActionSkill, c.r.def.SkillCD, 0)
	}
	return c.actionInfo(d, action.SkillState, false), nil
}

func (c *char) Burst(_ map[string]int) (action.Info, error) {
	d := &c.r.burst
	c.queueHits(d.hits, attacks.AttackTagElementalBurst, c.TalentLvlBurst(), false, nil)
	if c.r.def.BurstCD > 0 {
		c.SetCD(action.ActionBurst, c.r.def.BurstCD)
	}
	c.ConsumeEnergy(min(5, d.frames.canQueue))
	return c.actionInfo(d, action.BurstState, false), nil
}

func (c *char) Dash(p map[string]int) (action.Info, error) {
	ai, err := c.Character.Dash(p)
	if err != nil || c.r.def.Frames.Dash <= 0 {
		return ai, err
	}
	f := c.r.def.Frames.Dash
	ai.Frames = func(action.Action) int { return f }
	ai.AnimationLength = f
	ai.CanQueueAfter = f
	return ai, nil
}

func (c *char) Jump(p map[string]int) (action.Info, error) {
	ai, err := c.Character.Jump(p)
	if err != nil || c.r.def.Frames.Jump <= 0 || c.Core.Player.Airborne() != player.Grounded {
		return ai, err
	}
	f := c.r.def.Frames.Jump
	ai.Frames = func(action.Action) int { return f }
	ai.AnimationLength = f
	ai.CanQueueAfter = f
	return ai, nil
}
