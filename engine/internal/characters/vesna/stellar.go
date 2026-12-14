package vesna

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

const (
	stellarBonusKey  = "vesna-stellar-bonus"
	stellarSwirlText = " (Stellar Swirl)"
)

// Vesna enters Radiance: Stellar Swirl for 8s after a nearby party member triggers a Stellar Swirl
// reaction (the status is added to every character by the reaction itself).
func (c *char) radianceSwirl() bool {
	return c.StatusIsActive(reactable.RadianceSwirlKey)
}

func (c *char) stellarBaseBonus() float64 {
	return min(c.TotalAtk()/100.0*0.007, 0.14)
}

// Stellar Jubilee: Splendid Prelude
// When party members trigger Cryo Swirl, it will be changed to a Stellar Swirl reaction, and party
// members' Base DMG for the Stellar Swirl will be increased based on Vesna's ATK. Every 100 ATK she
// has increases the Base Stellar Swirl DMG by 0.7%. The maximum DMG increase that can be gained
// this way is 14%.
// After a party member triggers a Stellar Swirl reaction nearby, Vesna enters the Radiance:
// Stellar Swirl state for 8s.
//
// Unlike Odette/Sandrone, Vesna does not convert Superconduct, so only Stellar Swirl is affected.
func (c *char) stellarInit() {
	c.Core.Flags.Custom[reactable.StellarSwirlEnableKey] = 1

	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.AttackTag != attacks.AttackTagDirectStellarSwirl {
			return
		}

		bonus := c.stellarBaseBonus()
		if c.Core.Flags.LogDebug {
			c.Core.Log.NewEvent("vesna adding stellar base damage", glog.LogCharacterEvent, c.Index()).Write("bonus", bonus)
		}
		atk.Info.BaseDmgBonus += bonus
	}, stellarBonusKey)

	c.Core.Events.Subscribe(event.OnSpecialReactionAttack, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.AttackTag != attacks.AttackTagReactionStellarSwirl {
			return
		}

		bonus := c.stellarBaseBonus()
		if c.Core.Flags.LogDebug {
			c.Core.Log.NewEvent("vesna adding stellar base damage", glog.LogCharacterEvent, c.Index()).Write("bonus", bonus)
		}
		atk.Info.BaseDmgBonus += bonus
	}, stellarBonusKey+"-reaction")
}
