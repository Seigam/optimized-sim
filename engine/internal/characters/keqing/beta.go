package keqing

import (
	"github.com/genshinsim/gcsim/internal/template/enlightenment"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
	"github.com/genshinsim/gcsim/pkg/osim/betakit"
)

// osim: Keqing's GI 7.4 beta kit (her Enlightenment rework, v7.3.50 beta data,
// docs/beta/keqing-7.3.50.md), selected by the profile param beta=1 (+params=[beta=1], or a
// character correction with betaKit: true). Without it the live kit runs unchanged. Talent tables
// are the live ones (the beta data lists them unchanged). Estimates are listed in config.yml.

// The label (osimInfo().betaKits, talents.json) is a literal here: tools/engine-tables reads it.
func init() {
	betakit.Register(keys.Keqing, "GI 7.4 beta (v7.3.50)")
}

const (
	// Thunderbrand: per-opponent mark, 10 s (enemy status, follows the enemy's hitlag).
	// "Stormscar" in the Seal of Accord text is taken to be the same mark.
	thunderbrandKey      = "keqing-thunderbrand"
	thunderbrandDuration = 10 * 60

	// Sublime Starslash: 280% ATK Electro, Elemental Skill DMG.
	starslashAbil = "Sublime Starslash"
	starslashMult = 2.8
	// estimate: the Starslash lands 10 frames after what unleashes it (no frame data)
	starslashDelay = 10
	// estimate: "nearby" for Seal of Accord = within 8 m of Keqing (her burst's radius)
	sealRadius = 8

	// Grand Accord: "deals X% of its original DMG"
	grandAccordNormal = 1.15 // Normal and Charged Attacks
	grandAccordSkill  = 1.25 // Elemental Skill (Sublime Starslash included) and Burst

	betaA4EM         = 80
	betaC1ElectroKey = "keqing-c1-thunderbrand"
	betaC1Electro    = 0.15
	betaC1Duration   = 10 * 60
	betaC4NAKey      = "keqing-c4-thunderbrand"
	betaC4NA         = 0.2
	betaC4NADuration = 10 * 60
	betaC4AccordKey  = "keqing-c4-accord"
	betaC4Accord     = 0.2
	betaC6CritDMG    = 0.06
)

// betaInit sets up the beta kit's passive parts (called from Init when c.beta).
func (c *char) betaInit() {
	// Grand Accord tracking (Keqing is Radiant Yang; a Profound Yin member completes the pair)
	enlightenment.Init(c.Core)
	// the party does not change during a run
	c.accord = enlightenment.HasAccord(c.Core, c.CharWrapper)
	label, _ := betakit.Label(keys.Keqing)
	c.Core.Log.NewEvent("keqing beta kit", glog.LogCharacterEvent, c.Index()).
		Write("label", label).
		Write("accord", c.accord)

	if c.ConsOn(1) {
		c.c1Thunderbrand = make([]float64, attributes.EndStatType)
		c.c1Thunderbrand[attributes.ElectroP] = betaC1Electro
	}
	if c.ConsOn(4) {
		c.betaC4Init()
	}
}

// grandAccordScale applies Grand Accord to an attack of the beta kit: Normal and Charged Attacks
// deal 115% of their original DMG, Elemental Skill (Sublime Starslash included) and Burst 125%.
// Like gcsim's other "X% of its original DMG" effects (Wriothesley C2, Neuvillette A1) this scales
// the talent multiplier when the attack is created; flat DMG added later is not scaled. Plunging
// Attacks are not affected. Live kit: no-op.
func (c *char) grandAccordScale(ai *info.AttackInfo) {
	if !c.beta || !enlightenment.GrandAccordActive(c.Core) {
		return
	}
	switch ai.AttackTag {
	case attacks.AttackTagNormal, attacks.AttackTagExtra:
		ai.Mult *= grandAccordNormal
	case attacks.AttackTagElementalArt, attacks.AttackTagElementalArtHold, attacks.AttackTagElementalBurst:
		ai.Mult *= grandAccordSkill
	}
}

// applyThunderbrand marks an opponent for 10 s (a new application refreshes the duration).
// C1 (beta): after Keqing applies Thunderbrand, Electro DMG +15% for 10 s.
func (c *char) applyThunderbrand(e info.Enemy, src string) {
	e.AddStatus(thunderbrandKey, thunderbrandDuration, true)
	c.Core.Log.NewEvent("keqing thunderbrand applied", glog.LogCharacterEvent, c.Index()).
		Write("target", e.Key()).
		Write("source", src)
	if c.c1Thunderbrand != nil {
		c.AddStatMod(character.StatMod{
			Base:         modifier.NewBaseWithHitlag(betaC1ElectroKey, betaC1Duration),
			AffectedStat: attributes.ElectroP,
			Amount: func() []float64 {
				return c.c1Thunderbrand
			},
		})
	}
}

// starslash unleashes 1 Sublime Starslash against e: 280% ATK Electro, Elemental Skill DMG.
// Choices (no data): 1U Electro without ICD (ICDTagNone: every Starslash applies Electro; they
// are rare), a single-target hit on e, snapshot when it lands, starslashDelay frames after the
// trigger. Grand Accord (125%) is read when it is unleashed.
func (c *char) starslash(e info.Enemy, src string) {
	ai := info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       starslashAbil,
		AttackTag:  attacks.AttackTagElementalArt,
		ICDTag:     attacks.ICDTagNone,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypeSlash,
		Element:    attributes.Electro,
		Durability: 25,
		Mult:       starslashMult,
	}
	c.grandAccordScale(&ai)
	c.Core.Log.NewEvent("keqing sublime starslash", glog.LogCharacterEvent, c.Index()).
		Write("target", e.Key()).
		Write("source", src).
		Write("mult", ai.Mult)
	c.Core.QueueAttack(ai, combat.NewSingleTargetHit(e.Key()), starslashDelay, starslashDelay)
}

// stilettoCB: Accord: the Lightning Stiletto applies Thunderbrand to the opponents it hits.
func (c *char) stilettoCB() info.AttackCBFunc {
	if !c.beta || !c.accord {
		return nil
	}
	return func(a info.AttackCB) {
		if e, ok := a.Target.(info.Enemy); ok {
			c.applyThunderbrand(e, "lightning stiletto")
		}
	}
}

// burstStrikeCB: when the strike hits an opponent with Thunderbrand, Keqing unleashes 1 Sublime
// Starslash against it, otherwise the strike applies Thunderbrand. Used for the final strike
// (Accord) and, with C2, the first strike (no Accord needed). The strikes do not consume the mark
// (the text only says so for Seal of Accord), so with C2 both strikes can unleash a Starslash on
// the same mark.
func (c *char) burstStrikeCB(src string) info.AttackCBFunc {
	return func(a info.AttackCB) {
		e, ok := a.Target.(info.Enemy)
		if !ok {
			return
		}
		if e.StatusIsActive(thunderbrandKey) {
			c.starslash(e, src)
			return
		}
		c.applyThunderbrand(e, src)
	}
}

// burstFirstCB is the first strike's callback: C2 (beta).
func (c *char) burstFirstCB() info.AttackCBFunc {
	if !c.beta || !c.ConsOn(2) {
		return nil
	}
	return c.burstStrikeCB("starward sword first strike (c2)")
}

// burstFinalCB is the final strike's callback: Accord (beta).
func (c *char) burstFinalCB() info.AttackCBFunc {
	if !c.beta || !c.accord {
		return nil
	}
	return c.burstStrikeCB("starward sword final strike")
}

// sealOfAccord (Accord, Normal Attack talent): when a Charged Attack lands (checked at its first
// hit) and an opponent with Thunderbrand is nearby, Keqing dispels the mark on her target (the
// primary target if it is marked, else the closest marked opponent within sealRadius) and
// unleashes 1 Sublime Starslash against it. Once per Charged Attack.
func (c *char) sealOfAccord() {
	e := c.thunderbrandTarget()
	if e == nil {
		return
	}
	e.DeleteStatus(thunderbrandKey)
	c.Core.Log.NewEvent("keqing seal of accord", glog.LogCharacterEvent, c.Index()).
		Write("target", e.Key())
	c.starslash(e, "seal of accord")
}

func (c *char) thunderbrandTarget() info.Enemy {
	marked := c.Core.Combat.ClosestEnemiesWithinArea(
		combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, sealRadius),
		func(e info.Enemy) bool { return e.StatusIsActive(thunderbrandKey) },
	)
	if len(marked) == 0 {
		return nil
	}
	if p := c.Core.Combat.PrimaryTarget(); p != nil {
		for _, e := range marked {
			if e.Key() == p.Key() {
				return e
			}
		}
	}
	return marked[0]
}

// betaC4Init: C4 (beta) additions. After an off-field character's attack hits an opponent with
// Thunderbrand, Keqing's Normal and Charged Attack DMG +20% for 10 s. Accord: all Enlightened
// party members' Elemental Skill and Burst DMG +20% (for the whole run: the party, and so Accord,
// does not change).
func (c *char) betaC4Init() {
	c.c4Thunderbrand = make([]float64, attributes.EndStatType)
	c.c4Thunderbrand[attributes.DmgP] = betaC4NA
	c.Core.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		e, ok := args[0].(info.Enemy)
		if !ok {
			return
		}
		atk, ok := args[1].(*info.AttackEvent)
		if !ok {
			return
		}
		if atk.Info.ActorIndex == c.Core.Player.Active() {
			return
		}
		// a character's attacks, not transformative reaction damage credited to it
		if atk.Info.AttackTag.IsReaction() && !atk.Info.AttackTag.IsDirect() {
			return
		}
		if !e.StatusIsActive(thunderbrandKey) {
			return
		}
		c.AddAttackMod(character.AttackMod{
			Base: modifier.NewBaseWithHitlag(betaC4NAKey, betaC4NADuration),
			Amount: func(atk *info.AttackEvent, _ info.Target) []float64 {
				switch atk.Info.AttackTag {
				case attacks.AttackTagNormal, attacks.AttackTagExtra:
					return c.c4Thunderbrand
				}
				return nil
			},
		})
	}, betaC4NAKey)

	if !c.accord {
		return
	}
	c.c4Accord = make([]float64, attributes.EndStatType)
	c.c4Accord[attributes.DmgP] = betaC4Accord
	for _, ch := range c.Core.Player.Chars() {
		if !enlightenment.IsEnlightened(ch.Base.Key) {
			continue
		}
		ch.AddAttackMod(character.AttackMod{
			Base: modifier.NewBase(betaC4AccordKey, -1),
			Amount: func(atk *info.AttackEvent, _ info.Target) []float64 {
				switch atk.Info.AttackTag {
				case attacks.AttackTagElementalArt, attacks.AttackTagElementalArtHold, attacks.AttackTagElementalBurst:
					return c.c4Accord
				}
				return nil
			},
		})
	}
}

// betaCondition: gcsl fields of the beta kit (.keqing.beta, .keqing.thunderbrand).
func (c *char) betaCondition(field string) (any, bool) {
	switch field {
	case "beta":
		if c.beta {
			return 1, true
		}
		return 0, true
	case "thunderbrand":
		// remaining frames of Thunderbrand on the primary target (0 without)
		e, ok := c.Core.Combat.PrimaryTarget().(info.Enemy)
		if !ok || !e.StatusIsActive(thunderbrandKey) {
			return 0, true
		}
		return e.StatusExpiry(thunderbrandKey) - c.Core.F, true
	}
	return nil, false
}
