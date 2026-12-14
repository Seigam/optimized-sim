package osim_test

// Energy run (0.7.0): osim.AttachEnergy against hand-computed windows and against gcsim's own
// collector (pkg/optimization/optstats.OptimizerERStat) on whole runs.

import (
	"errors"
	"fmt"
	"math"
	"strings"
	"testing"

	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/gcs/eval"
	"github.com/genshinsim/gcsim/pkg/optimization/optstats"
	"github.com/genshinsim/gcsim/pkg/osim"
	"github.com/genshinsim/gcsim/pkg/simulation"
	"github.com/genshinsim/gcsim/pkg/simulator"
	"github.com/genshinsim/gcsim/pkg/stats"
)

// Xiangling (burst 80, ER 120%) and Fischl (burst 60, ER 100%), no script, burst energy ignored.
const energyHandCfg = `
xiangling char lvl=90/90 cons=0 talent=9,9,9;
xiangling add weapon="dullblade" refine=1 lvl=90/90;
xiangling add stats er=0.2;
fischl char lvl=90/90 cons=0 talent=9,9,9;
fischl add weapon="dullblade" refine=1 lvl=90/90;
target lvl=100 resist=0.1 pos=0,2.4 radius=1;
options iteration=1 duration=20 ignore_burst_energy=true;
active xiangling;
`

type energyHand struct {
	c   *core.Core
	col *osim.EnergyCollector
	gc  optstats.CollectorCustomStats[optstats.CustomEnergyStatsBuffer]
	xl  *character.CharWrapper
}

func newEnergyHand(t *testing.T, includeFirst bool) *energyHand {
	t.Helper()
	c := newCore(t, energyHandCfg)
	col, err := osim.AttachEnergy(c, includeFirst)
	if err != nil {
		t.Fatal(err)
	}
	gc, err := optstats.OptimizerERStat(c)
	if err != nil {
		t.Fatal(err)
	}
	return &energyHand{c: c, col: col, gc: gc, xl: c.Player.ByIndex(0)}
}

// pyro gives Xiangling (active, same element: 3 energy × ER per particle) n particles.
func (h *energyHand) pyro(n float64) {
	h.xl.ReceiveParticle(character.Particle{Source: "test", Num: n, Ele: attributes.Pyro}, true, 2)
}

func (h *energyHand) burst() { h.xl.ConsumeEnergy(0) }

func (h *energyHand) char(t *testing.T, i int) osim.EnergyCharacter {
	t.Helper()
	return h.col.Result().Characters[i]
}

func wantValue(t *testing.T, label string, got *float64, want float64) {
	t.Helper()
	if got == nil || !near(*got, want) {
		if got == nil {
			t.Errorf("%v: null, want %v", label, want)
		} else {
			t.Errorf("%v: %v, want %v", label, *got, want)
		}
	}
}

// The three windows of energyHandScript:
//
//	burst 0: 3 particles at ER 1.2 (raw 9)                              → 80/9 = 8.889, weighted 1.2
//	burst 1: 5 particles at 1.2 + 5 at 1.5 (raw 15 + 15), +20 flat      → (80−20)/30 = 2, weighted 1.35
//	burst 2: 12 particles at 1.5 (raw 36), 10 energy drained (flat −10) → (80+10)/36 = 2.5, weighted 1.5
func energyHandScript(h *energyHand) {
	h.pyro(3)
	h.burst()
	h.pyro(5)
	h.xl.BaseStats[attributes.ER] += 0.3
	h.pyro(5)
	h.xl.AddEnergy("test", 20)
	h.burst()
	h.pyro(12)
	h.xl.AddEnergy("drain", -10)
	h.burst()
}

func TestEnergyByHand(t *testing.T) {
	for _, first := range []bool{false, true} {
		h := newEnergyHand(t, first)
		energyHandScript(h)

		bursts := h.col.Bursts(0)
		want := []osim.EnergyBurst{
			{Cost: 80, Raw: 9, Flat: 0, WeightedER: 1.2, ERNeeded: 80.0 / 9, Reachable: true},
			{Cost: 80, Raw: 30, Flat: 20, WeightedER: 1.35, ERNeeded: 2, Reachable: true},
			{Cost: 80, Raw: 36, Flat: -10, WeightedER: 1.5, ERNeeded: 2.5, Reachable: true},
		}
		if len(bursts) != len(want) {
			t.Fatalf("bursts %+v", bursts)
		}
		gc := h.gc.Flush(h.c)
		for j, w := range want {
			b := bursts[j]
			if b.Cost != w.Cost || !near(b.Raw, w.Raw) || !near(b.Flat, w.Flat) || !near(b.WeightedER, w.WeightedER) ||
				!near(b.ERNeeded, w.ERNeeded) || !b.Reachable {
				t.Errorf("burst %v: %+v, want %+v", j, b, w)
			}
			// gcsim's own collector: the same numbers, bit for bit
			if b.ERNeeded != gc.ErNeeded[0][j] || b.WeightedER != gc.WeightedER[0][j] {
				t.Errorf("burst %v: %v / %v, gcsim %v / %v", j, b.ERNeeded, b.WeightedER, gc.ErNeeded[0][j], gc.WeightedER[0][j])
			}
		}

		xl := h.char(t, 0)
		if xl.Key != "xiangling" || xl.EnergyMax != 80 || !near(xl.ER, 1.2) {
			t.Errorf("first %v: xiangling %+v (ER is the one at the start, before the +0.3)", first, xl)
		}
		if first {
			wantValue(t, "first: erNeeded", xl.ERNeeded, 80.0/9)
			wantValue(t, "first: additional", xl.Additional, 80.0/9-1.2)
			if xl.Bursts != 3 {
				t.Errorf("first: bursts %v", xl.Bursts)
			}
		} else {
			// additional = max(2 − 1.35, 2.5 − 1.5): ER needed minus the ER the particles came with
			wantValue(t, "erNeeded", xl.ERNeeded, 2.5)
			wantValue(t, "additional", xl.Additional, 1)
			if xl.Bursts != 2 {
				t.Errorf("bursts %v", xl.Bursts)
			}
		}

		// Fischl never bursts: 1 and 1 − ER
		fi := h.char(t, 1)
		er := h.c.Player.ByIndex(1).Stat(attributes.ER)
		if fi.Key != "fischl" || fi.EnergyMax != 60 || fi.ER != er || fi.Bursts != 0 {
			t.Errorf("fischl %+v", fi)
		}
		wantValue(t, "fischl erNeeded", fi.ERNeeded, 1)
		wantValue(t, "fischl additional", fi.Additional, 1-er)
	}
}

func TestEnergyFlatAndUnreachable(t *testing.T) {
	h := newEnergyHand(t, false)
	h.burst() // first burst, not counted (an empty window)
	xl := h.char(t, 0)
	wantValue(t, "only the first burst: erNeeded", xl.ERNeeded, 1)
	wantValue(t, "only the first burst: additional", xl.Additional, 1-1.2)
	if xl.Bursts != 0 {
		t.Errorf("bursts %v", xl.Bursts)
	}

	// flat energy alone covers the cost: 1 (gcsim says 999999999999.9), weighted ER = ER at the burst
	h.xl.AddEnergy("flat", 80)
	h.burst()
	xl = h.char(t, 0)
	wantValue(t, "flat 80: erNeeded", xl.ERNeeded, 1)
	wantValue(t, "flat 80: additional", xl.Additional, 1-1.2)
	if b := h.col.Bursts(0)[1]; !b.Reachable || b.Raw != 0 || b.Flat != 80 {
		t.Errorf("flat burst %+v", b)
	}

	// flat energy falls short and no particles: no ER makes it → null
	h.xl.AddEnergy("flat", 50)
	h.burst()
	xl = h.char(t, 0)
	if xl.ERNeeded != nil || xl.Additional != nil || xl.Bursts != 2 {
		t.Errorf("unreachable: %+v", xl)
	}
	if b := h.col.Bursts(0)[2]; b.Reachable {
		t.Errorf("flat 50 burst reachable: %+v", b)
	}
	// stays null whatever comes after
	h.pyro(100)
	h.burst()
	if xl = h.char(t, 0); xl.ERNeeded != nil || xl.Bursts != 3 {
		t.Errorf("after an unreachable burst: %+v", xl)
	}
	gc := h.gc.Flush(h.c)
	if gc.ErNeeded[0][2] != 999999999999.9 || gc.ErNeeded[0][1] != 999999999999.9 {
		t.Errorf("gcsim: %v", gc.ErNeeded[0])
	}

	// with includeFirstBurst an empty first window is unreachable
	h = newEnergyHand(t, true)
	h.burst()
	if xl = h.char(t, 0); xl.ERNeeded != nil || xl.Additional != nil || xl.Bursts != 1 {
		t.Errorf("includeFirstBurst, empty first window: %+v", xl)
	}
}

func TestEnergyJSONAndErrors(t *testing.T) {
	h := newEnergyHand(t, false)
	h.burst()
	h.xl.AddEnergy("flat", 50)
	h.burst()
	js := h.col.Result().JSON()
	if !strings.HasPrefix(js, `{"characters":[{"key":"xiangling","energyMax":80,"er":1.2,"erNeeded":null,"additional":null,"bursts":1},{"key":"fischl","energyMax":60,"er":1,"erNeeded":1,"additional":0,"bursts":0}]}`) {
		t.Errorf("JSON %v", js)
	}

	// a core that waits for burst energy: refused
	_, err := osim.AttachEnergy(newCore(t, teamCfg("xiangling", "fischl")), false)
	if !errors.Is(err, osim.ErrEnergyNeedsIgnoreBurstEnergy) {
		t.Errorf("without ignore_burst_energy: %v", err)
	}

	if inf := osim.GetInfo(); !inf.EnergyRun || inf.Version != "0.7.0" || !strings.Contains(osim.InfoJSON(), `"energyRun":true`) {
		t.Errorf("info %v %v", inf.EnergyRun, inf.Version)
	}
}

// A sample-config-like team: Favonius particles, Raiden's burst refunding energy (flat), Engulfing
// Lightning's ER after the burst (ER changes within windows), enemy particle drops.
const energyTeamCfg = `
raiden char lvl=90/90 cons=0 talent=9,9,10;
raiden add weapon="engulfinglightning" refine=1 lvl=90/90;
raiden add set="emblemofseveredfate" count=4;
raiden add stats hp=4780 atk=311 er=0.518 electro%=0.466 cr=0.311;
raiden add stats def=37 hp=508 atk=35 atk%=0.169 er=0.188 em=40 cr=0.272 cd=0.979;
xingqiu char lvl=90/90 cons=6 talent=9,9,10;
xingqiu add weapon="sacrificialsword" refine=5 lvl=90/90;
xingqiu add set="emblemofseveredfate" count=4;
xingqiu add stats hp=4780 atk=311 atk%=0.466 hydro%=0.466 cr=0.311;
xingqiu add stats def=44 hp=269 hp%=0.105 atk=54 atk%=0.157 er=0.175 em=19 cr=0.233 cd=0.917;
xiangling char lvl=90/90 cons=6 talent=9,9,10;
xiangling add weapon="thecatch" refine=5 lvl=90/90;
xiangling add set="emblemofseveredfate" count=4;
xiangling add stats hp=4780 atk=311 er=0.518 pyro%=0.466 cr=0.311;
xiangling add stats def=58 hp=299 hp%=0.058 atk=31 atk%=0.134 er=0.123 em=79 cr=0.249 cd=0.886;
bennett char lvl=90/90 cons=6 talent=6,9,9;
bennett add weapon="favoniussword" refine=3 lvl=90/90;
bennett add set="noblesseoblige" count=4;
bennett add stats hp=4780 atk=311 er=0.518 pyro%=0.466 cr=0.311;
bennett add stats def=81 hp=687 hp%=0.152 atk=37 atk%=0.105 er=0.246 em=58 cr=0.194 cd=0.381;
target lvl=100 resist=0.1 pos=0,2.4 radius=1 particle_threshold=250000 particle_drop_count=1;
energy every interval=480,720 amount=1;
options iteration=1 duration=90 swap_delay=12;
active raiden;
%BUFFS%
while 1 {
  raiden skill;
  xingqiu skill, burst, attack;
  bennett skill, burst;
  xiangling burst, skill;
  bennett skill;
  raiden burst;
  raiden attack:4, charge, attack:4, charge, attack:3, charge;
}
`

type energyRun struct {
	res   osim.EnergyResult
	col   *osim.EnergyCollector
	gc    optstats.CustomEnergyStatsBuffer
	stats stats.Result
}

// energyIteration runs one iteration the way osimEnergySeeded does: burst energy ignored on a
// copy of the parsed config, the collector attached after simulation.New. collect=false runs the
// same iteration without any collector.
func energyIteration(t *testing.T, simcfg *info.ActionList, gcsl ast.Node, seed int64, first, collect bool) energyRun {
	t.Helper()
	cfg := simcfg.Copy()
	cfg.Settings.IgnoreBurstEnergy = true
	c, err := simulation.NewCore(seed, false, cfg)
	if err != nil {
		t.Fatal(err)
	}
	ev, err := eval.NewEvaluator(ast.NewFile(), gcsl.Copy(), c)
	if err != nil {
		t.Fatal(err)
	}
	sim, err := simulation.New(cfg, ev, c)
	if err != nil {
		t.Fatal(err)
	}
	var out energyRun
	var gc optstats.CollectorCustomStats[optstats.CustomEnergyStatsBuffer]
	if collect {
		if out.col, err = osim.AttachEnergy(c, first); err != nil {
			t.Fatal(err)
		}
		if gc, err = optstats.OptimizerERStat(c); err != nil {
			t.Fatal(err)
		}
	}
	if out.stats, err = sim.Run(); err != nil {
		t.Fatal(err)
	}
	if collect {
		out.res = out.col.Result()
		out.gc = gc.Flush(c)
	}
	return out
}

func parseCfg(t *testing.T, cfg string) (*info.ActionList, ast.Node) {
	t.Helper()
	simcfg, gcsl, err := simulator.Parse(ast.NewFile(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	return simcfg, gcsl
}

func TestEnergyRunMatchesGcsim(t *testing.T) {
	simcfg, gcsl := parseCfg(t, strings.Replace(energyTeamCfg, "%BUFFS%", "", 1))
	keys := []string{"raidenshogun", "xingqiu", "xiangling", "bennett"}
	costs := []float64{90, 80, 80, 60}
	compared := 0
	for seed := int64(1); seed <= 10; seed++ {
		r := energyIteration(t, simcfg, gcsl, seed, false, true)
		all := energyIteration(t, simcfg, gcsl, seed, true, true)
		bare := energyIteration(t, simcfg, gcsl, seed, false, false)
		if r.stats.TotalDamage != bare.stats.TotalDamage || r.stats.Duration != bare.stats.Duration {
			t.Fatalf("seed %v: the collectors changed the run: %v vs %v", seed, r.stats.TotalDamage, bare.stats.TotalDamage)
		}
		agg := optstats.NewEnergyAggBuffer(simcfg)
		agg.Add(r.gc)
		for i, ch := range r.res.Characters {
			if ch.Key != keys[i] || ch.EnergyMax != costs[i] {
				t.Fatalf("seed %v: character %v %+v", seed, i, ch)
			}
			if ch.ER != all.res.Characters[i].ER || ch.ER < 1 {
				t.Errorf("seed %v %v: ER at the start %v / %v", seed, ch.Key, ch.ER, all.res.Characters[i].ER)
			}
			bursts := r.col.Bursts(i)
			if len(bursts) == 0 {
				t.Fatalf("seed %v %v: no burst", seed, ch.Key)
			}
			// per burst: gcsim's numbers, bit for bit
			if len(r.gc.ErNeeded[i]) != len(bursts) {
				t.Fatalf("seed %v %v: %v bursts, gcsim %v", seed, ch.Key, len(bursts), len(r.gc.ErNeeded[i]))
			}
			for j, b := range bursts {
				g := r.gc.ErNeeded[i][j]
				if b.WeightedER != r.gc.WeightedER[i][j] || (b.Raw > 0 && b.ERNeeded != g) || (b.Raw == 0 && g != 999999999999.9) {
					t.Errorf("seed %v %v burst %v: %+v, gcsim %v / %v", seed, ch.Key, j, b, g, r.gc.WeightedER[i][j])
				}
			}
			// the first burst is skipped unless asked for
			if ch.Bursts != len(bursts)-1 || all.res.Characters[i].Bursts != len(bursts) {
				t.Errorf("seed %v %v: counted %v / %v of %v", seed, ch.Key, ch.Bursts, all.res.Characters[i].Bursts, len(bursts))
			}
			if ch.ERNeeded == nil || ch.Additional == nil {
				t.Errorf("seed %v %v: unreachable %+v", seed, ch.Key, bursts)
				continue
			}
			if *ch.ERNeeded < 1 {
				t.Errorf("seed %v %v: erNeeded %v", seed, ch.Key, *ch.ERNeeded)
			}
			if a := all.res.Characters[i].ERNeeded; a != nil && *a < *ch.ERNeeded {
				t.Errorf("seed %v %v: with the first burst %v < %v", seed, ch.Key, *a, *ch.ERNeeded)
			}
			// gcsim's reduction (CustomEnergyAggBuffer.Add) when every counted burst had particles
			counted := bursts[1:]
			withParticles := len(counted) > 0
			for _, b := range counted {
				withParticles = withParticles && b.Raw > 0
			}
			if seed == 1 {
				firstToo := "unreachable"
				if a := all.res.Characters[i].ERNeeded; a != nil {
					firstToo = fmt.Sprintf("%.4f", *a)
				}
				t.Logf("seed 1 %v: ER %.4f, %v bursts, erNeeded %.4f, additional %.4f (first burst counted: %v)", ch.Key, ch.ER,
					len(bursts), *ch.ERNeeded, *ch.Additional, firstToo)
			}
			if withParticles {
				compared++
				if *ch.ERNeeded != agg.ErNeeded[i][0] || *ch.Additional != agg.AdditionalErNeeded[i][0] {
					t.Errorf("seed %v %v: %v / %v, gcsim %v / %v", seed, ch.Key, *ch.ERNeeded, *ch.Additional,
						agg.ErNeeded[i][0], agg.AdditionalErNeeded[i][0])
				}
			}
		}
	}
	if compared < 30 {
		t.Errorf("only %v of 40 character iterations compared with gcsim's reduction", compared)
	}
	t.Logf("%v of 40 character iterations compared with gcsim's reduction", compared)
	// the parsed config is not touched: normal runs still wait for energy
	if simcfg.Settings.IgnoreBurstEnergy {
		t.Error("the parsed config was switched to ignore burst energy")
	}
}

// Flat energy (the osim buff energy effect: +10 to Xiangling per skill) lowers her ER need.
func TestEnergyFlatLowersNeed(t *testing.T) {
	defer osim.Reset()
	mustRegisterJSON(t, `{"buffs": [{"id": "xl-energy", "scope": "character", "appliesTo": {"character": "xiangling"},
		"effects": [{"stat": "energy", "value": 10}],
		"timing": {"kind": "triggered", "trigger": {"event": "skill", "by": {"character": "xiangling"}}, "durationS": 1}}]}`)
	without, gw := parseCfg(t, strings.Replace(energyTeamCfg, "%BUFFS%", "", 1))
	with, gf := parseCfg(t, strings.Replace(energyTeamCfg, "%BUFFS%", `osim_buff("xl-energy");`, 1))
	var sumWithout, sumWith float64
	for seed := int64(1); seed <= 10; seed++ {
		a := energyIteration(t, without, gw, seed, false, true).res.Characters[2]
		b := energyIteration(t, with, gf, seed, false, true).res.Characters[2]
		if a.ERNeeded == nil || b.ERNeeded == nil {
			t.Fatalf("seed %v: unreachable %+v %+v", seed, a, b)
		}
		if *b.ERNeeded > *a.ERNeeded || a.Bursts != b.Bursts {
			t.Errorf("seed %v: with flat energy %v (%v bursts), without %v (%v)", seed, *b.ERNeeded, b.Bursts, *a.ERNeeded, a.Bursts)
		}
		sumWithout += *a.ERNeeded
		sumWith += *b.ERNeeded
	}
	if !(sumWith < sumWithout) || math.IsNaN(sumWith) {
		t.Errorf("mean ER needed with the flat energy %v, without %v", sumWith/10, sumWithout/10)
	}
}
