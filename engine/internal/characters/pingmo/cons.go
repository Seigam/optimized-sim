package pingmo

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

const (
	c1Key         = "pingmo-c1"
	c1Duration    = 6 * 60
	c1AtkPerStack = 0.1
	c1PanoramaAtk = 0.2

	c4Key      = "pingmo-c4"
	c4Duration = 6 * 60
	c4DefShred = -0.3

	c6CritKey      = "pingmo-c6-crit-dmg"
	c6CritDuration = 3 * 60
	c6CritDMG      = 1.0
	c6Key          = "pingmo-c6"
	c6Duration     = 8 * 60
	c6InfusionKey  = "pingmo-c6-infusion"
	c6Hits         = 7
	c6FlatAtk      = 3.6
)

var c1TypeKeys = [manifestTypes]string{"pingmo-c1-lake-lotus", "pingmo-c1-mountain-pavilion", "pingmo-c1-zithersong"}

// C1
// The Cleansing ATK cap becomes 3000 (cleansingAmount). When an Enigma manifests, Pingmo's ATK is
// increased by 10% for 6 s, max 3 stacks; each scenery type gives at most 1 stack (one 6 s window
// per type). With A4, Preserved Panorama also gives Pingmo 20% ATK. The burst does not count as a
// manifestation here.
func (c *char) c1Init() {
	if !c.ConsOn(1) {
		return
	}
	c.c1Buff = make([]float64, attributes.EndStatType)
	c.AddStatMod(character.StatMod{
		Base:         modifier.NewBase(c1Key, -1),
		AffectedStat: attributes.ATKP,
		Amount: func() []float64 {
			v := 0.0
			for _, k := range c1TypeKeys {
				if c.StatusIsActive(k) {
					v += c1AtkPerStack
				}
			}
			if c.Base.Ascension >= 4 && c.StatusIsActive(panoramaKey) {
				v += c1PanoramaAtk
			}
			if v == 0 {
				return nil
			}
			c.c1Buff[attributes.ATKP] = v
			return c.c1Buff
		},
	})
}

func (c *char) c1OnManifest(t manifestType) {
	if !c.ConsOn(1) {
		return
	}
	c.AddStatus(c1TypeKeys[t], c1Duration, false)
}

// C2 (cleansing.go): Cleansing DMG x1.5; Pingmo's Accord shares her Cleansing with every other party
// member.

// C4
// When an Enigma manifests, the opponents its Hydro application / Vista hits have their DEF
// decreased by 30% for 6 s.
func (c *char) c4CB() info.AttackCBFunc {
	if !c.ConsOn(4) {
		return nil
	}
	return func(a info.AttackCB) {
		e, ok := a.Target.(*enemy.Enemy)
		if !ok {
			return
		}
		e.AddDefMod(info.DefMod{
			Base:  modifier.NewBase(c4Key, c4Duration),
			Value: c4DefShred,
		})
	}
}

// C6
// Within 3 s after a party member gains Cleansing, their CRIT DMG is increased by 100%. Within 8 s
// after the burst, Pingmo's Normal, Charged and Plunging Attacks are infused with Hydro and her Normal
// Attacks deal additional DMG equal to 360% of her ATK; the effect (infusion included) ends after her
// Normal Attacks hit 7 times (counted per opponent hit, like Yun Jin's burst).
func (c *char) c6Init() {
	if !c.ConsOn(6) {
		return
	}
	c.c6Buff = make([]float64, attributes.EndStatType)
	c.c6Buff[attributes.CD] = c6CritDMG
	for _, ch := range c.Core.Player.Chars() {
		ch.AddStatMod(character.StatMod{
			Base:         modifier.NewBase(c6CritKey+"-buff", -1),
			AffectedStat: attributes.CD,
			Amount: func() []float64 {
				if !ch.StatusIsActive(c6CritKey) {
					return nil
				}
				return c.c6Buff
			},
		})
	}

	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk, ok := args[1].(*info.AttackEvent)
		if !ok || atk.Info.ActorIndex != c.Index() || atk.Info.AttackTag != attacks.AttackTagNormal {
			return
		}
		if !c.c6Active() {
			return
		}
		amt := c6FlatAtk * c.TotalAtk()
		atk.Info.FlatDmg += amt
		c.c6Hits--
		if c.Core.Flags.LogDebug {
			c.Core.Log.NewEvent("pingmo c6 adding damage", glog.LogPreDamageMod, c.Index()).
				Write("dmg_added", amt).
				Write("hits_left", c.c6Hits)
		}
		if c.c6Hits <= 0 {
			c.c6End()
		}
	}, c6Key)
}

func (c *char) c6Active() bool {
	return c.ConsOn(6) && c.c6Hits > 0 && c.StatusIsActive(c6Key)
}

func (c *char) c6OnCleansing(ch *character.CharWrapper) {
	if !c.ConsOn(6) {
		return
	}
	ch.AddStatus(c6CritKey, c6CritDuration, false)
}

func (c *char) c6OnBurst() {
	if !c.ConsOn(6) {
		return
	}
	c.c6Hits = c6Hits
	c.AddStatus(c6Key, c6Duration, false)
	c.Core.Player.AddWeaponInfuse(
		c.Index(),
		c6InfusionKey,
		attributes.Hydro,
		c6Duration,
		true,
		attacks.AttackTagNormal, attacks.AttackTagExtra, attacks.AttackTagPlunge,
	)
}

func (c *char) c6End() {
	c.DeleteStatus(c6Key)
	c.c6Hits = 0
	// a 0-frame infusion replaces (ends) the overridable C6 infusion
	if c.Core.Player.WeaponInfuseIsActive(c.Index(), c6InfusionKey) {
		c.Core.Player.AddWeaponInfuse(c.Index(), c6InfusionKey, attributes.Hydro, 0, true)
	}
	c.logEvent("pingmo c6 ended")
}
