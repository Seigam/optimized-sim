package osim

// Energy run (0.7.0): gcsim's own "ER needed" calculation for one iteration, per character.
//
// The collector is a copy of the substat optimizer's pkg/optimization/optstats.OptimizerERStat
// (and of the per-iteration reduction in optstats.CustomEnergyAggBuffer.Add). It cannot import
// it: optstats imports pkg/simulation, which imports this package (imports.osim.go). Per burst it
// records the same numbers as OptimizerERStat (same events, same sums in the same order, so the
// values are bit-identical; energy_test.go checks it). What differs is the reduction:
//
//   - includeFirstBurst decides whether a character's first burst counts (gcsim always skips it:
//     characters start with full energy, so its window says nothing);
//   - a window without particle energy is 1 when its flat energy covers the cost and
//     unreachable (null) otherwise, instead of gcsim's 999999999999.9 for both;
//   - an iteration without a counted burst gives ER needed 1 and additional 1 − ER at the start
//     (gcsim: 1 and 1 − 99999999999).
//
// engine/OSIM.md "Energy run" describes the export (osimEnergySeeded) built on it.

import (
	"encoding/json"
	"errors"

	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
)

// EnergyBurst is one burst of a character in an energy run: the energy gained in its window
// (since the character's previous burst, or the start of the iteration) and what it needs.
type EnergyBurst struct {
	Frame int     // frame the burst's energy was drained
	Cost  float64 // energy drained (the burst cost)
	// Raw is the particle energy of the window divided by the ER at the time it arrived.
	Raw float64
	// Flat is the non-particle energy of the window (AddEnergy: weapon passives, the osim buff
	// energy effect …), not scaled by ER; negative changes count only as far as they drained.
	Flat float64
	// WeightedER is the ER of the window's particles weighted by their raw energy; the ER at the
	// burst when the window had no particle energy.
	WeightedER float64
	// ERNeeded = max((Cost − Flat) / Raw, 1); 1 without particle energy when Flat ≥ Cost.
	// Meaningless when Reachable is false.
	ERNeeded float64
	// Reachable is false when the window has no particle energy and its flat energy falls short:
	// no ER makes that burst.
	Reachable bool
}

// EnergyCharacter is one character's result of an energy iteration (the JSON of
// osimEnergySeeded; packages/core/src/engine.ts EnergyCharacterSamples holds these per iteration).
type EnergyCharacter struct {
	Key       string  `json:"key"`       // gcsim key
	EnergyMax float64 `json:"energyMax"` // burst cost
	ER        float64 `json:"er"`        // ER at the start (fraction, 1.3 = 130%)
	// ERNeeded is the highest ER needed of the counted bursts, 1 without one, nil when a counted
	// burst is unreachable.
	ERNeeded *float64 `json:"erNeeded"`
	// Additional is the highest ERNeeded − WeightedER of the counted bursts, 1 − ER without one,
	// nil when a counted burst is unreachable.
	Additional *float64 `json:"additional"`
	Bursts     int      `json:"bursts"` // counted bursts
}

// EnergyResult is the result of one energy iteration, characters in config order.
type EnergyResult struct {
	Characters []EnergyCharacter `json:"characters"`
}

// JSON is the result as osimEnergySeeded returns it.
func (r EnergyResult) JSON() string {
	b, err := json.Marshal(r)
	if err != nil {
		return ErrorJSON(err)
	}
	return string(b)
}

// EnergyCollector records the bursts of one energy iteration.
type EnergyCollector struct {
	includeFirst bool
	chars        []*energyChar
}

type energyChar struct {
	char      *character.CharWrapper
	key       string
	energyMax float64
	er        float64
	// the open window
	raw   float64 // Σ particle energy / ER
	erRaw float64 // Σ ER × raw (for the weighted ER)
	flat  float64
	// bursts so far
	bursts []EnergyBurst
}

// ErrEnergyNeedsIgnoreBurstEnergy: an energy run must ignore burst energy, otherwise the rotation
// waits for energy and every window holds just enough.
var ErrEnergyNeedsIgnoreBurstEnergy = errors.New("energy run: the core must ignore burst energy (Settings.IgnoreBurstEnergy, options ignore_burst_energy=true)")

// AttachEnergy attaches an energy collector to a core that ignores burst energy. Call it after
// simulation.New (the characters are initialized: the ER at the start is read here) and before
// the run. includeFirstBurst counts each character's first burst (start with no energy).
func AttachEnergy(c *core.Core, includeFirstBurst bool) (*EnergyCollector, error) {
	if !c.Flags.IgnoreBurstEnergy {
		return nil, ErrEnergyNeedsIgnoreBurstEnergy
	}
	chars := c.Player.Chars()
	col := &EnergyCollector{includeFirst: includeFirstBurst, chars: make([]*energyChar, len(chars))}
	for i, ch := range chars {
		col.chars[i] = &energyChar{
			char:      ch,
			key:       ch.Base.Key.String(),
			energyMax: ch.EnergyMax,
			er:        ch.Stat(attributes.ER),
		}
	}

	// optstats.OptimizerERStat, "substat-opt-energy-log"
	c.Events.Subscribe(event.OnEnergyChange, func(args ...any) {
		ch := args[0].(*character.CharWrapper)
		preEnergy := args[1].(float64)
		amount := args[2].(float64)
		isParticle := args[4].(bool)
		ec := col.at(ch.Index())
		if ec == nil {
			return
		}
		if isParticle {
			er := ch.Stat(attributes.ER)
			if er <= 0 {
				return // no particle energy arrives either (gcsim would divide by 0)
			}
			raw := amount / er
			ec.raw += raw
			ec.erRaw += er * raw
			return
		}
		if amount < 0 {
			ec.flat -= min(-amount, preEnergy)
		} else {
			ec.flat += amount
		}
	}, "osim-energy-change")

	// optstats.OptimizerERStat, "substat-opt-energy-burst-log"
	c.Events.Subscribe(event.OnEnergyBurst, func(args ...any) {
		ch := args[0].(*character.CharWrapper)
		cost := args[2].(float64)
		ec := col.at(ch.Index())
		if ec == nil {
			return
		}
		b := EnergyBurst{Frame: c.F, Cost: cost, Raw: ec.raw, Flat: ec.flat, Reachable: true}
		if ec.raw == 0 {
			b.WeightedER = ch.Stat(attributes.ER)
		} else {
			b.WeightedER = ec.erRaw / ec.raw
		}
		switch {
		case ec.raw > 0:
			b.ERNeeded = max((cost-ec.flat)/ec.raw, 1.0)
		case ec.flat >= cost:
			b.ERNeeded = 1
		default:
			b.Reachable = false
		}
		ec.bursts = append(ec.bursts, b)
		ec.raw, ec.erRaw, ec.flat = 0, 0, 0
	}, "osim-energy-burst")

	return col, nil
}

func (col *EnergyCollector) at(i int) *energyChar {
	if i < 0 || i >= len(col.chars) {
		return nil
	}
	return col.chars[i]
}

// Bursts returns the bursts of character i (team order) so far, the first one included.
func (col *EnergyCollector) Bursts(i int) []EnergyBurst {
	ec := col.at(i)
	if ec == nil {
		return nil
	}
	return ec.bursts
}

// Result reduces the iteration (call it after the run): per character the highest ER needed and
// additional ER over the counted bursts (optstats.CustomEnergyAggBuffer.Add).
func (col *EnergyCollector) Result() EnergyResult {
	out := EnergyResult{Characters: make([]EnergyCharacter, len(col.chars))}
	for i, ec := range col.chars {
		out.Characters[i] = ec.result(col.includeFirst)
	}
	return out
}

func (ec *energyChar) result(includeFirst bool) EnergyCharacter {
	r := EnergyCharacter{Key: ec.key, EnergyMax: ec.energyMax, ER: ec.er}
	needed, additional := 1.0, 1-ec.er // no counted burst
	reachable, seen := true, false
	for j, b := range ec.bursts {
		if j == 0 && !includeFirst {
			continue
		}
		r.Bursts++
		if !b.Reachable {
			reachable = false
			continue
		}
		needed = max(needed, b.ERNeeded)
		if seen {
			additional = max(additional, b.ERNeeded-b.WeightedER)
		} else {
			additional, seen = b.ERNeeded-b.WeightedER, true
		}
	}
	if reachable {
		r.ERNeeded, r.Additional = &needed, &additional
	}
	return r
}
