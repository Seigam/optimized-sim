package pingmo

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

// Scenery types an Enigma manifests as.
type manifestType int

const (
	lakeLotus        manifestType = iota // active character's Normal/Charged/Plunging Attack hit
	mountainPavilion                     // any party member's Elemental Skill or Burst hit
	zithersong                           // Arbored Zithersong: Epiphany's own Enigma, automatic
	manifestTypes
)

var (
	manifestNames  = [manifestTypes]string{"Lake Lotus", "Mountain Pavilion", "Arbored Zithersong"}
	manifestCDKeys = [manifestTypes]string{"pingmo-lake-lotus-cd", "pingmo-mountain-pavilion-cd", ""}
	vistaAbils     = [manifestTypes]string{
		"Type 1 On-Field Vista (Lake Lotus)",
		"Type 2 Off-Field Vista (Mountain Pavilion)",
		"Type 3 Pingmo Vista (Arbored Zithersong)",
	}
)

const (
	// estimate: at most 2 Enigmas wait near opponents at once; a creation at the cap is lost (the
	// timer keeps running). A newly created realm starts with 1 Enigma.
	enigmaCap = 2
	// Enigma ("Transfixing Truth") creation interval: 3.2 s (skill table)
	enigmaInterval = 192
	// Arbored Zithersong interval: 3.4 s (burst table); the first one 3.4 s after the burst
	zitherInterval = 204
	// manifestation trigger cooldowns (kit text)
	lakeLotusCD        = 3 * 60
	mountainPavilionCD = 4 * 60
	// A1: -0.4 s per stack on every interval and trigger cooldown
	a1Reduction = 24
	// estimate: Epiphany lasts as long as a realm (20 s from the burst)
	epiphanyDuration = realmDuration

	// estimate: the plain Hydro application (Creation realm) lands 10 frames after the manifestation,
	// a Vista (Epiphany) 20 frames after it; both hit around the primary target. Attack data (user's
	// table, 2026-12-14): Cylinder R=4.5 H=6 for the application and all three Vistas.
	applicationDelay = 10
	vistaDelay       = 20
	manifestRadius   = 4.5

	applicationAbil = "Enigma Manifestation (Hydro)"
)

func (c *char) realmActive() bool { return c.realmExpiry > c.Core.F }

func (c *char) epiphanyActive() bool { return c.realmActive() && c.epiphanyExpiry > c.Core.F }

func (c *char) enigmaInterval() int { return enigmaInterval - a1Reduction*c.a1Stacks }

func (c *char) zitherInterval() int { return zitherInterval - a1Reduction*c.a1Stacks }

func (c *char) manifestCD(t manifestType) int {
	cd := lakeLotusCD
	if t == mountainPavilion {
		cd = mountainPavilionCD
	}
	return cd - a1Reduction*c.a1Stacks
}

// openRealm creates the Sub-Space Creation realm (with its first Enigma) or, while a realm exists,
// refreshes its duration (the Enigmas and the creation timer carry on).
func (c *char) openRealm(by string) {
	if c.realmActive() {
		c.realmExpiry = c.Core.F + realmDuration
		c.logEvent("pingmo sub-space realm refreshed").
			Write("by", by).
			Write("expiry", c.realmExpiry)
		return
	}
	c.realmSrc++
	src := c.realmSrc
	c.realmExpiry = c.Core.F + realmDuration
	c.epiphanyExpiry = -1
	c.enigmas = 0
	c.logEvent("pingmo sub-space realm created").
		Write("by", by).
		Write("expiry", c.realmExpiry)
	c.addEnigma()
	c.Core.Tasks.Add(func() { c.enigmaTick(src) }, c.enigmaInterval())
	c.Core.Tasks.Add(func() { c.realmExpiryCheck(src) }, realmDuration)
}

func (c *char) realmExpiryCheck(src int) {
	if src != c.realmSrc {
		return
	}
	if d := c.realmExpiry - c.Core.F; d > 0 {
		c.Core.Tasks.Add(func() { c.realmExpiryCheck(src) }, d)
		return
	}
	c.enigmas = 0
	c.zitherSrc++
	c.logEvent("pingmo sub-space realm ended")
}

func (c *char) enigmaTick(src int) {
	if src != c.realmSrc || !c.realmActive() {
		return
	}
	c.addEnigma()
	c.Core.Tasks.Add(func() { c.enigmaTick(src) }, c.enigmaInterval())
}

func (c *char) addEnigma() {
	if c.enigmas >= enigmaCap {
		return
	}
	c.enigmas++
	c.logEvent("pingmo enigma created").Write("enigmas", c.enigmas)
}

// openEpiphany creates the Sub-Space Epiphany realm or upgrades the current realm (refreshing its
// duration), and (re)starts the Arbored Zithersong timer.
func (c *char) openEpiphany() {
	c.openRealm("burst")
	c.epiphanyExpiry = c.Core.F + epiphanyDuration
	c.zitherSrc++
	zs := c.zitherSrc
	c.logEvent("pingmo sub-space epiphany").Write("expiry", c.epiphanyExpiry)
	c.Core.Tasks.Add(func() { c.zitherTick(zs) }, c.zitherInterval())
}

func (c *char) zitherTick(zs int) {
	if zs != c.zitherSrc || !c.epiphanyActive() {
		return
	}
	c.manifest(zithersong)
	c.Core.Tasks.Add(func() { c.zitherTick(zs) }, c.zitherInterval())
}

// isEnigmaAttack reports whether an attack is Pingmo's own manifestation (Hydro application or
// Vista). Those never trigger manifestations (no self-feeding loop).
func (c *char) isEnigmaAttack(atk *info.AttackEvent) bool {
	if atk.Info.ActorIndex != c.Index() {
		return false
	}
	switch atk.Info.Abil {
	case applicationAbil, vistaAbils[lakeLotus], vistaAbils[mountainPavilion], vistaAbils[zithersong]:
		return true
	}
	return false
}

// Lake Lotus: the active character hits an opponent with a Normal, Charged or Plunging Attack.
// Mountain Pavilion: a party member hits an opponent with an Elemental Skill or Burst (Pingmo's skill
// and burst hits count, her manifestations do not). The trigger is the hit's damage event, so the
// triggering hit itself does not see the Cleansing stack it produces.
func (c *char) enigmaTriggers() {
	c.Core.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		if c.enigmas == 0 || !c.realmActive() {
			return
		}
		atk, ok := args[1].(*info.AttackEvent)
		if !ok || c.isEnigmaAttack(atk) {
			return
		}
		switch atk.Info.AttackTag {
		case attacks.AttackTagNormal, attacks.AttackTagExtra, attacks.AttackTagPlunge:
			if atk.Info.ActorIndex != c.Core.Player.Active() {
				return
			}
			c.tryManifest(lakeLotus)
		case attacks.AttackTagElementalArt, attacks.AttackTagElementalArtHold, attacks.AttackTagElementalBurst:
			c.tryManifest(mountainPavilion)
		}
	}, "pingmo-enigma-triggers")
}

func (c *char) tryManifest(t manifestType) {
	key := manifestCDKeys[t]
	if c.StatusIsActive(key) {
		return
	}
	c.enigmas--
	c.AddStatus(key, c.manifestCD(t), false)
	c.manifest(t)
}

// manifest: Pingmo gains 1 Cleansing; in Creation the manifestation applies Hydro to nearby
// opponents (no DMG), in Epiphany it deals the scenery's Vista DMG instead. Both are Pingmo's own
// attacks (her stats, her reactions); the triggering attack is not changed.
func (c *char) manifest(t manifestType) {
	c.lastManifest[t] = c.Core.F
	epiphany := c.epiphanyActive()
	c.logEvent("pingmo enigma manifested").
		Write("scenery", manifestNames[t]).
		Write("epiphany", epiphany).
		Write("enigmas_left", c.enigmas)

	c.gainCleansing(1, manifestNames[t])
	if epiphany {
		c.vista(t)
	} else {
		c.hydroApplication()
	}
	c.c1OnManifest(t)
	c.a4OnManifest()
}

// Attack data (user's table, 2026-12-14): the application ("Enigma Manifest", no DMG) and the three
// Vistas are 1U Hydro in one ICD group, Pingmo_GadgetAttack: 1 application per 1.5 s, shared by all
// four (one ICD tag; the first hit of a window applies, the rest of the window does not).
// Tagged AttackTagNone: it is not a skill/burst hit for other effects and does not consume Cleansing.
func (c *char) hydroApplication() {
	ai := info.AttackInfo{
		ActorIndex:   c.Index(),
		Abil:         applicationAbil,
		AttackTag:    attacks.AttackTagNone,
		ICDTag:       attacks.ICDTagPingmoGadgetAttack,
		ICDGroup:     attacks.ICDGroupPingmoGadgetAttack,
		StrikeType:   attacks.StrikeTypeDefault,
		Element:      attributes.Hydro,
		Durability:   25,
		Mult:         0,
		IsDeployable: true,
	}
	ap := combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, manifestRadius)
	c.Core.QueueAttack(ai, ap, applicationDelay, applicationDelay, c.c4CB())
}

// Vistas are Elemental Burst DMG (their multipliers are in the burst table), 1U Hydro in the
// Pingmo_GadgetAttack ICD group with the application above.
func (c *char) vista(t manifestType) {
	ai := info.AttackInfo{
		ActorIndex:   c.Index(),
		Abil:         vistaAbils[t],
		AttackTag:    attacks.AttackTagElementalBurst,
		ICDTag:       attacks.ICDTagPingmoGadgetAttack,
		ICDGroup:     attacks.ICDGroupPingmoGadgetAttack,
		StrikeType:   attacks.StrikeTypeDefault,
		Element:      attributes.Hydro,
		Durability:   25,
		Mult:         c.vistaMult(t),
		IsDeployable: true,
	}
	ap := combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, manifestRadius)
	c.Core.QueueAttack(ai, ap, vistaDelay, vistaDelay, c.c4CB())
}

// the tables are read at use time: character corrections write them in place
func (c *char) vistaMult(t manifestType) float64 {
	lvl := c.TalentLvlBurst()
	switch t {
	case lakeLotus:
		return vistaOnField[lvl]
	case mountainPavilion:
		return vistaOffField[lvl]
	default:
		return vistaPingmo[lvl]
	}
}
