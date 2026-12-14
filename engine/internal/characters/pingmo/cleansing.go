package pingmo

import (
	"github.com/genshinsim/gcsim/internal/template/enlightenment"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
)

const (
	// cleansingKey is the status (20 s) and the tag (stack count) of Cleansing on any party member:
	// gcsl `.<char>.tags.pingmo-cleansing`, `.<char>.status.pingmo-cleansing`.
	cleansingKey       = "pingmo-cleansing"
	cleansingDuration  = 20 * 60
	cleansingMaxStacks = 5
	// Cleansing counts Pingmo's ATK up to this cap (skill table; C1: 3000)
	cleansingAtkCap   = 2500
	c1CleansingAtkCap = 3000
	c2CleansingMult   = 1.5
)

// cleansingStacks returns a party member's Cleansing stacks.
func cleansingStacks(ch *character.CharWrapper) int {
	if !ch.StatusIsActive(cleansingKey) {
		return 0
	}
	return ch.Tags[cleansingKey]
}

// gainCleansing gives Pingmo n Cleansing stacks. Accord (Enlightenment): other Enlightened party
// members gain the same number; C2: all other party members do.
func (c *char) gainCleansing(n int, src string) {
	c.addCleansing(c.CharWrapper, n, src)
	if !enlightenment.HasAccord(c.Core, c.CharWrapper) {
		return
	}
	for _, other := range c.Core.Player.Chars() {
		if other.Index() == c.Index() {
			continue
		}
		if !c.ConsOn(2) && !enlightenment.IsEnlightened(other.Base.Key) {
			continue
		}
		c.addCleansing(other, n, src)
	}
}

// estimate: every gain refreshes the 20 s duration of all of the member's stacks; at 5 stacks a gain
// only refreshes the duration.
func (c *char) addCleansing(ch *character.CharWrapper, n int, src string) {
	stacks := min(cleansingStacks(ch)+n, cleansingMaxStacks)
	ch.SetTag(cleansingKey, stacks)
	ch.AddStatus(cleansingKey, cleansingDuration, false)
	// keep the tag honest for gcsl once the status runs out (a status is active through its expiry
	// frame)
	c.Core.Tasks.Add(func() {
		if !ch.StatusIsActive(cleansingKey) {
			ch.SetTag(cleansingKey, 0)
		}
	}, cleansingDuration+1)
	c.Core.Log.NewEvent("pingmo cleansing gained", glog.LogCharacterEvent, ch.Index()).
		Write("source", src).
		Write("gained", n).
		Write("stacks", stacks)
	c.c6OnCleansing(ch)
}

// Cleansing DMG increase per stack consumed: the skill table's on-field (Normal/Charged/Plunging
// Attack) or off-field (Elemental Skill/Burst) percentage of Pingmo's current ATK (counted up to the
// cap), C2 x1.5.
func (c *char) cleansingAmount(onField bool) float64 {
	pct := cleansingOffField[c.TalentLvlSkill()]
	if onField {
		pct = cleansingOnField[c.TalentLvlSkill()]
	}
	capAtk := float64(cleansingAtkCap)
	if c.ConsOn(1) {
		capAtk = c1CleansingAtkCap
	}
	amt := pct * min(c.TotalAtk(), capAtk)
	if c.ConsOn(2) {
		amt *= c2CleansingMult
	}
	return amt
}

// Consumption: the active character's Normal/Charged/Plunging Attack hit, or an off-field
// character's Elemental Skill/Burst hit, consumes 1 of that character's stacks per opponent hit
// (OnEnemyHit runs once per target on that target's copy of the attack) and adds the DMG as flat
// DMG, like Shenhe's quills / Yun Jin's burst. Pingmo's own off-field Vistas are burst DMG and so
// consume her stacks too. Hits without DMG (Mult and flat DMG 0: pure element applications) consume
// nothing.
func (c *char) cleansingHook() {
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk, ok := args[1].(*info.AttackEvent)
		if !ok || atk.Info.ActorIndex < 0 {
			return
		}
		ch := c.Core.Player.ByIndex(atk.Info.ActorIndex)
		if ch == nil {
			return
		}
		n := cleansingStacks(ch)
		if n == 0 {
			return
		}
		active := atk.Info.ActorIndex == c.Core.Player.Active()
		var onField bool
		switch atk.Info.AttackTag {
		case attacks.AttackTagNormal, attacks.AttackTagExtra, attacks.AttackTagPlunge:
			if !active {
				return
			}
			onField = true
		case attacks.AttackTagElementalArt, attacks.AttackTagElementalArtHold, attacks.AttackTagElementalBurst:
			if active {
				return
			}
		default:
			return
		}
		if atk.Info.Mult == 0 && atk.Info.FlatDmg == 0 {
			return
		}
		amt := c.cleansingAmount(onField)
		atk.Info.FlatDmg += amt
		ch.SetTag(cleansingKey, n-1)
		if c.Core.Flags.LogDebug {
			c.Core.Log.NewEvent("pingmo cleansing consumed", glog.LogPreDamageMod, atk.Info.ActorIndex).
				Write("abil", atk.Info.Abil).
				Write("on_field", onField).
				Write("dmg_added", amt).
				Write("stacks_left", n-1)
		}
	}, "pingmo-cleansing")
}
