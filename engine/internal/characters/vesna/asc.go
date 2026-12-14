package vesna

import (
	"slices"

	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

const (
	a1Duration    = 20 * 60
	a1MaxStacks   = 6
	a1MultPerStak = 0.1

	a4Key = "vesna-a4"
)

// Rite of Spring's Procession
// After Vesna uses the special Elemental Skill Windborne Sword or the Elemental Burst For the
// Tsaritsa!, she also gains 1 stack of Disciplinary Action which lasts 20s. Max 6 stacks, and the
// duration of each stack is independent of the others'.
// When she has Disciplinary Action stacks active, the Spirit Blades summoned by Vesna will deal DMG
// equal to (100% + 10% × Disciplinary Action stack count) of the original DMG instead. All active
// stacks of Disciplinary Action are cleared when Vesna uses the Elemental Skill The Art of Victory
// or when she leaves the field.
//
// The stack is added when the cast starts, so the Spirit Blades of that cast already count it.
// At max stacks a new stack replaces the oldest one.
func (c *char) a1AddStack() {
	if c.Base.Ascension < 1 {
		return
	}
	c.a1Prune()
	if len(c.a1Stacks) >= a1MaxStacks {
		c.a1Stacks = c.a1Stacks[1:]
	}
	c.a1Stacks = append(c.a1Stacks, c.Core.F+a1Duration)
	c.logEvent("vesna disciplinary action stack added").Write("stacks", len(c.a1Stacks))
}

func (c *char) a1Fill() {
	if c.Base.Ascension < 1 {
		return
	}
	c.a1Stacks = c.a1Stacks[:0]
	for range a1MaxStacks {
		c.a1Stacks = append(c.a1Stacks, c.Core.F+a1Duration)
	}
	c.logEvent("vesna disciplinary action stacks filled").Write("stacks", len(c.a1Stacks))
}

func (c *char) a1Clear(reason string) {
	if len(c.a1Stacks) == 0 {
		return
	}
	c.a1Stacks = c.a1Stacks[:0]
	c.logEvent("vesna disciplinary action stacks cleared").Write("reason", reason)
}

// stacks are appended in expiry order, so expired ones are at the front
func (c *char) a1Prune() {
	i := slices.IndexFunc(c.a1Stacks, func(exp int) bool { return exp > c.Core.F })
	if i == -1 {
		c.a1Stacks = c.a1Stacks[:0]
		return
	}
	c.a1Stacks = c.a1Stacks[i:]
}

func (c *char) a1Count() int {
	c.a1Prune()
	return len(c.a1Stacks)
}

func (c *char) a1SpiritBladeMult() float64 {
	if c.Base.Ascension < 1 {
		return 1
	}
	return 1 + a1MultPerStak*float64(c.a1Count())
}

// Truth Prevails
// Radiance: Stellar Swirl: Vesna will gain the corresponding effect based on the Elemental Type of
// her party members:
// - For every Cryo or Anemo character in her current party, Vesna's ATK increases by 6%; and
// - For every character of all other Elemental Types in her current party, Vesna's Elemental
// Mastery increases by 25 instead.
// (Vesna herself counts as an Anemo party member.)
func (c *char) a4Init() {
	if c.Base.Ascension < 4 {
		return
	}

	cryoAnemo, other := 0, 0
	for _, char := range c.Core.Player.Chars() {
		switch char.Base.Element {
		case attributes.Cryo, attributes.Anemo:
			cryoAnemo++
		default:
			other++
		}
	}

	mult := c.c4A4Mult()
	c.a4Buff = make([]float64, attributes.EndStatType)
	c.a4Buff[attributes.ATKP] = 0.06 * float64(cryoAnemo) * mult
	c.a4Buff[attributes.EM] = 25 * float64(other) * mult

	c.AddStatMod(character.StatMod{
		Base:         modifier.NewBase(a4Key, -1),
		AffectedStat: attributes.NoStat,
		Amount: func() []float64 {
			if !c.radianceSwirl() {
				return nil
			}
			return c.a4Buff
		},
	})
}
