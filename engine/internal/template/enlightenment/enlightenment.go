// Package enlightenment implements the party mechanic shared by the GI 7.x "Enlightenment"
// characters (osim: written here, not upstream gcsim; first users: Pingmo and Keqing's beta kit,
// 7.4 beta):
//
//   - An Enlightened character has an aspect: Radiant Yang, Profound Yin or both. The aspects are a
//     fixed table by character key (aspects, below; immutable package data, so concurrent runs share
//     nothing mutable). A listed character counts as Enlightened whatever its kit: live kits simply
//     do not read it, so their own results do not change. Every Enlightenment quest is assumed done.
//   - Accord: Enlightened party members have Accord while the party has at least one Radiant Yang
//     and at least one Profound Yin character. A character with both aspects counts for each, so it
//     satisfies Accord alone.
//   - Grand Accord: a party status (core.Status key GrandAccordKey, GrandAccordDuration = 30 s) that
//     all party members gain when a Radiant Yang character and a Profound Yin character each use an
//     Elemental Skill or Burst within PairWindow (30 s) of each other; at most once every
//     GrandAccordCD (18 s, core.Status key GrandAccordCDKey). A character with both aspects
//     satisfies both halves with one skill or burst (estimate: the game text only describes two
//     characters).
//
// This package only answers "is it on" (HasAccord, GrandAccordActive, ContractLevel). What a
// character gets from its own Accord / Grand Accord is that character's code. Characters that read
// Grand Accord call Init from their Init(); anything else that reads it (artifact sets, weapons)
// calls it too. gcsl: `.status.grand-accord` is the remaining Grand Accord duration in frames.
package enlightenment

import (
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
)

// Aspect of an Enlightened character (a bit set).
type Aspect uint8

const (
	RadiantYang Aspect = 1 << iota
	ProfoundYin
)

// Has reports whether a includes every bit of b.
func (a Aspect) Has(b Aspect) bool { return b != 0 && a&b == b }

// aspects are the Enlightened characters and their aspects (GI 7.4 beta, from the user's data,
// 2026-12-13). Read-only: never written after package initialisation. Qingping (Profound Yin) is
// not in the engine. Add new 7.x characters here.
var aspects = map[keys.Char]Aspect{
	keys.Chongyun: RadiantYang,
	keys.Xiao:     RadiantYang,
	keys.Ganyu:    RadiantYang,
	keys.Yanfei:   RadiantYang,
	keys.Keqing:   RadiantYang,
	keys.HuTao:    RadiantYang,
	keys.Yelan:    ProfoundYin,
	keys.Shenhe:   ProfoundYin,
	keys.Xianyun:  ProfoundYin,
	keys.Zhongli:  RadiantYang | ProfoundYin,
	keys.Pingmo:   RadiantYang | ProfoundYin,
}

const (
	// GrandAccordKey is the core.Status key of Grand Accord (all party members have it while active).
	GrandAccordKey = "grand-accord"
	// GrandAccordCDKey is the core.Status key of the 18 s Grand Accord cooldown.
	GrandAccordCDKey = "grand-accord-cd"

	GrandAccordDuration = 30 * 60
	GrandAccordCD       = 18 * 60
	// PairWindow is the "within X s of each other" window between a Radiant Yang and a Profound Yin
	// skill/burst: 30 s (the user's data, 2026-12-13). It does not matter for a character with both
	// aspects (Pingmo, Zhongli).
	PairWindow = 30 * 60

	yangCastKey = "enlightenment-radiant-yang-cast"
	yinCastKey  = "enlightenment-profound-yin-cast"
	subKey      = "enlightenment-grand-accord"
)

// AspectOf returns the aspect of a character key (0 when it is not Enlightened).
func AspectOf(k keys.Char) Aspect { return aspects[k] }

// IsEnlightened reports whether a character key is Enlightened (has any aspect).
func IsEnlightened(k keys.Char) bool { return aspects[k] != 0 }

// Enlightened lists every Enlightened character key with its aspect (a copy).
func Enlightened() map[keys.Char]Aspect {
	out := make(map[keys.Char]Aspect, len(aspects))
	for k, a := range aspects {
		out[k] = a
	}
	return out
}

// Members returns the Enlightened party members in team order.
func Members(c *core.Core) []*character.CharWrapper {
	var out []*character.CharWrapper
	for _, ch := range c.Player.Chars() {
		if IsEnlightened(ch.Base.Key) {
			out = append(out, ch)
		}
	}
	return out
}

// PartyHasAccord reports whether the party has at least one Radiant Yang and at least one Profound
// Yin character.
func PartyHasAccord(c *core.Core) bool {
	var all Aspect
	for _, ch := range c.Player.Chars() {
		all |= aspects[ch.Base.Key]
	}
	return all.Has(RadiantYang | ProfoundYin)
}

// HasAccord reports whether a party member has Accord: it is Enlightened and the party has Accord.
func HasAccord(c *core.Core, ch *character.CharWrapper) bool {
	return IsEnlightened(ch.Base.Key) && PartyHasAccord(c)
}

// GrandAccordActive reports whether the party has Grand Accord.
func GrandAccordActive(c *core.Core) bool { return c.Status.Duration(GrandAccordKey) > 0 }

// ContractLevel is the party's Contract level as we read it: 0 without Accord, 1 with Accord, 2
// while Grand Accord is active (assumption: "Contract level 2" in 7.x texts such as the Empyrean
// Sojourn set means Grand Accord).
func ContractLevel(c *core.Core) int {
	switch {
	case !PartyHasAccord(c):
		return 0
	case GrandAccordActive(c):
		return 2
	default:
		return 1
	}
}

// Init subscribes the Grand Accord trigger (skill / burst use of the active character). Safe to
// call more than once per core: the subscriptions are keyed and replace each other.
func Init(c *core.Core) {
	f := func(...any) { onCast(c) }
	c.Events.Subscribe(event.OnSkill, f, subKey+"-skill")
	c.Events.Subscribe(event.OnBurst, f, subKey+"-burst")
}

// onCast runs when the active character uses a skill or burst (event.OnSkill / OnBurst are emitted
// before the ability itself runs).
func onCast(c *core.Core) {
	ch := c.Player.ActiveChar()
	a := aspects[ch.Base.Key]
	if a == 0 {
		return
	}
	if a.Has(RadiantYang) {
		c.Status.Add(yangCastKey, PairWindow)
	}
	if a.Has(ProfoundYin) {
		c.Status.Add(yinCastKey, PairWindow)
	}
	if c.Status.Duration(yangCastKey) == 0 || c.Status.Duration(yinCastKey) == 0 {
		return
	}
	if c.Status.Duration(GrandAccordCDKey) > 0 {
		return
	}
	c.Status.Add(GrandAccordKey, GrandAccordDuration)
	c.Status.Add(GrandAccordCDKey, GrandAccordCD)
	c.Log.NewEvent("grand accord gained", glog.LogStatusEvent, ch.Index()).
		Write("by", ch.Base.Key.String()).
		Write("duration", GrandAccordDuration)
}
