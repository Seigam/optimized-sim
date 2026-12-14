package pingmo

import (
	"github.com/genshinsim/gcsim/internal/template/enlightenment"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

const (
	a1MaxStacks = 2

	panoramaKey      = "pingmo-preserved-panorama"
	panoramaDuration = 10 * 60
	a4Window         = 6 * 60
	a4PerHundredAtk  = 0.016
	a4Max            = 0.4
	a4Key            = "pingmo-a4"

	grandAccordAtkKey = "pingmo-grand-accord"
	grandAccordAtk    = 0.3
)

// A1 Cloudborne Grandeur
// For each party member from Liyue apart from Pingmo, all Enigmas' creation interval and
// manifestation trigger cooldowns are decreased by 0.4 s. Max 2 stacks.
// Zibai (Liyue and Nod-Krai) counts.
func (c *char) a1Init() {
	c.a1Stacks = 0
	if c.Base.Ascension < 1 {
		return
	}
	for _, ch := range c.Core.Player.Chars() {
		if ch.Index() == c.Index() {
			continue
		}
		switch ch.CharZone {
		case info.ZoneLiyue, info.ZoneNodKraiZibai:
			c.a1Stacks++
		}
	}
	c.a1Stacks = min(c.a1Stacks, a1MaxStacks)
}

// A4 The Grand View Shines Upon All
// When an Enigma manifests, if all 3 scenery types have manifested within the last 6 s (this one
// included), Pingmo gains Preserved Panorama for 10 s: all party members gain 1.6% All Elemental
// DMG Bonus per 100 of Pingmo's ATK, max 40%. Using the burst counts as having manifested all 3
// sceneries.
//
// estimate: the bonus follows Pingmo's current ATK (read when each hit lands), it is not a
// snapshot. Physical DMG is not boosted.
func (c *char) a4Init() {
	if c.Base.Ascension < 4 {
		return
	}
	for _, ch := range c.Core.Player.Chars() {
		buf := make([]float64, attributes.EndStatType)
		ch.AddAttackMod(character.AttackMod{
			Base: modifier.NewBase(a4Key, -1),
			Amount: func(atk *info.AttackEvent, _ info.Target) []float64 {
				if !c.StatusIsActive(panoramaKey) {
					return nil
				}
				if atk.Info.Element == attributes.Physical {
					return nil
				}
				st := attributes.EleToDmgP(atk.Info.Element)
				if st == attributes.NoStat {
					return nil
				}
				clear(buf)
				buf[st] = c.a4Bonus()
				return buf
			},
		})
	}
}

func (c *char) a4Bonus() float64 {
	return min(c.TotalAtk()/100*a4PerHundredAtk, a4Max)
}

func (c *char) a4OnManifest() {
	if c.Base.Ascension < 4 {
		return
	}
	for _, f := range c.lastManifest {
		if c.Core.F-f > a4Window {
			return
		}
	}
	c.addPanorama("all 3 sceneries within 6s")
}

func (c *char) a4OnBurst() {
	if c.Base.Ascension < 4 {
		return
	}
	for i := range c.lastManifest {
		c.lastManifest[i] = c.Core.F
	}
	c.addPanorama("burst")
}

func (c *char) addPanorama(src string) {
	c.AddStatus(panoramaKey, panoramaDuration, false)
	c.logEvent("pingmo preserved panorama").
		Write("source", src).
		Write("dmg_bonus", c.a4Bonus())
}

// Enlightenment: Baneward (quest assumed done): Pingmo is both Radiant Yang and Profound Yin.
// Pingmo's Grand Accord: Pingmo and all Enlightened party members gain 30% ATK while the party has
// Grand Accord (internal/template/enlightenment). Pingmo's Accord is in gainCleansing.
func (c *char) grandAccordInit() {
	c.gaBuff = make([]float64, attributes.EndStatType)
	c.gaBuff[attributes.ATKP] = grandAccordAtk
	for _, ch := range c.Core.Player.Chars() {
		if ch.Index() != c.Index() && !enlightenment.IsEnlightened(ch.Base.Key) {
			continue
		}
		ch.AddStatMod(character.StatMod{
			Base:         modifier.NewBase(grandAccordAtkKey, -1),
			AffectedStat: attributes.ATKP,
			Amount: func() []float64 {
				if !enlightenment.GrandAccordActive(c.Core) {
					return nil
				}
				return c.gaBuff
			},
		})
	}
}
