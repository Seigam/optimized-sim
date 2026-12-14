package osim_test

import (
	"encoding/json"
	"errors"
	"math"
	"os"
	"strings"
	"testing"

	"github.com/genshinsim/gcsim/internal/characters/osimgeneric"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/gcs/eval"
	"github.com/genshinsim/gcsim/pkg/osim"
	"github.com/genshinsim/gcsim/pkg/simulation"
	"github.com/genshinsim/gcsim/pkg/simulator"
	"github.com/genshinsim/gcsim/pkg/stats"
)

func mustRegisterFile(t *testing.T, path string) {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := osim.RegisterJSON(data); err != nil {
		t.Fatal(err)
	}
}

func mustRegister(t *testing.T, c osim.Content) {
	t.Helper()
	if err := osim.Register(&c); err != nil {
		t.Fatal(err)
	}
}

func runSeed(cfg string, seed int64) (stats.Result, error) {
	file := ast.NewFile()
	simcfg, gcsl, err := simulator.Parse(file, cfg)
	if err != nil {
		return stats.Result{}, err
	}
	c, err := simulation.NewCore(seed, false, simcfg)
	if err != nil {
		return stats.Result{}, err
	}
	ev, err := eval.NewEvaluator(file, gcsl, c)
	if err != nil {
		return stats.Result{}, err
	}
	sim, err := simulation.New(simcfg, ev, c)
	if err != nil {
		return stats.Result{}, err
	}
	return sim.Run()
}

// newCore sets a run up without a script, for driving events by hand.
func newCore(t *testing.T, cfg string) *core.Core {
	t.Helper()
	simcfg, _, err := simulator.Parse(ast.NewFile(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	c, err := simulation.NewCore(1, false, simcfg)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := simulation.New(simcfg, nil, c); err != nil {
		t.Fatal(err)
	}
	return c
}

func advance(c *core.Core, frames int) {
	for range frames {
		c.F++
		c.Tick()
	}
}

func TestFixtureRegisters(t *testing.T) {
	defer osim.Reset()
	mustRegisterFile(t, "testdata/content.json")
	inf := osim.GetInfo()
	if inf.Version != osim.Version || len(inf.Buffs) != 3 || len(inf.Builtins) == 0 || inf.Builtins[0] != "osim_buff" {
		t.Errorf("info: %+v", inf)
	}
	s := inf.Slots[0]
	if !s.Registered || s.ID != "beta-hero" || s.Template != "keqing" || s.TemplateFrames != "ok" {
		t.Errorf("slot 1: %+v", s)
	}
	if inf.Slots[1].Registered {
		t.Error("slot 2 should be empty")
	}
}

func TestInvalidContentChangesNothing(t *testing.T) {
	defer osim.Reset()
	mustRegisterFile(t, "testdata/content.json")
	err := osim.RegisterJSON([]byte(`{
		"buffs": [
			{"id": "a", "scope": "team", "appliesTo": "all", "effects": [{"stat": "atk%", "value": 10}], "timing": {"kind": "permanent"}},
			{"id": "a", "scope": "team", "appliesTo": "all", "effects": [{"stat": "atk_", "value": 10}], "timing": {"kind": "permanent"}}
		],
		"characters": [{"slot": 7, "id": "c"}]
	}`))
	var ce *osim.ContentError
	if !errors.As(err, &ce) || len(ce.Items) != 3 {
		t.Fatalf("expected 3 item errors, got %v", err)
	}
	if !strings.Contains(osim.ErrorJSON(err), `"items"`) {
		t.Error("ErrorJSON has no items")
	}
	if len(osim.GetInfo().Buffs) != 3 {
		t.Error("previous content was replaced by invalid content")
	}
	if err := osim.RegisterJSON([]byte(`{not json`)); err == nil {
		t.Error("bad JSON accepted")
	}
}

func readFile(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestCustomCharacterTeamRuns(t *testing.T) {
	defer osim.Reset()
	mustRegisterFile(t, "testdata/content.json")
	cfg := readFile(t, "testdata/team.txt")
	for seed := int64(1); seed <= 3; seed++ {
		res, err := runSeed(cfg, seed)
		if err != nil {
			t.Fatal(err)
		}
		c := res.Characters[0]
		elements := map[string]float64{}
		for _, d := range c.DamageEvents {
			elements[d.Element] += d.Damage
		}
		if elements["electro"] <= 0 || elements["physical"]+elements["pyro"] <= 0 {
			t.Errorf("seed %v: custom character damage by element %v", seed, elements)
		}
		own := 0.0
		for _, e := range c.EnergyEvents {
			if e.Source == "osimcustom1" {
				own += e.Gained
			}
		}
		if own <= 0 {
			t.Errorf("seed %v: custom character got no energy from its own particles", seed)
		}
		bursts := 0
		for _, a := range c.ActionEvents {
			if a.Action == "burst" {
				bursts++
			}
		}
		if bursts == 0 {
			t.Errorf("seed %v: no burst", seed)
		}
	}
}

func TestDeterministicWithCustomContent(t *testing.T) {
	defer osim.Reset()
	mustRegisterFile(t, "testdata/content.json")
	cfg := readFile(t, "testdata/team.txt")
	a, err := runSeed(cfg, 42)
	if err != nil {
		t.Fatal(err)
	}
	b, err := runSeed(cfg, 42)
	if err != nil {
		t.Fatal(err)
	}
	if a.TotalDamage != b.TotalDamage {
		t.Errorf("same seed, different damage: %v vs %v", a.TotalDamage, b.TotalDamage)
	}
}

func TestUnregisteredSlotIsAnErrorInStrictMode(t *testing.T) {
	osim.Reset()
	osimgeneric.Strict = true
	defer func() { osimgeneric.Strict = false }()
	cfg := strings.ReplaceAll(readFile(t, "testdata/team.txt"), "osim_buff(", "# osim_buff(")
	_, err := runSeed(cfg, 1)
	if err == nil || !strings.Contains(err.Error(), "no custom character registered") {
		t.Errorf("expected unregistered slot error, got %v", err)
	}
}

const soloCfg = `
keqing char lvl=90/90 cons=0 talent=9,9,9;
keqing add weapon="dullblade" refine=1 lvl=90/90;
keqing add stats atk=300 cr=0.5 cd=1;
target lvl=100 resist=0.1 pos=0,2.4 radius=1;
options iteration=1 duration=20 swap_delay=12;
active keqing;
%BUFFS%
while 1 { keqing attack:5; }
`

func soloRun(t *testing.T, buffs string) float64 {
	t.Helper()
	res, err := runSeed(strings.Replace(soloCfg, "%BUFFS%", buffs, 1), 7)
	if err != nil {
		t.Fatal(err)
	}
	return res.TotalDamage
}

func permanent(id, stat string, value float64) osim.Buff {
	return osim.Buff{
		ID: id, Scope: "team", AppliesTo: osim.Selector{Kind: "all"},
		Effects: []osim.Effect{{Stat: stat, Value: value}},
		Timing:  osim.Timing{Kind: "permanent"},
	}
}

func TestPermanentBuffsChangeDamage(t *testing.T) {
	defer osim.Reset()
	mustRegister(t, osim.Content{
		Buffs: []osim.Buff{
			permanent("phys", "physical_dmg_", 100),
			permanent("flat", "normal_dmgInc", 1000),
			permanent("none", "burst_dmg_", 500), // keqing only attacks: no effect
		},
		Debuffs: []osim.Buff{permanent("shred", "physical_res_shred_", 10)},
	})
	base := soloRun(t, "")
	phys := soloRun(t, `osim_buff("phys");`)
	flat := soloRun(t, `osim_buff("flat");`)
	none := soloRun(t, `osim_buff("none");`)
	shred := soloRun(t, `osim_buff("shred");`)
	if !(phys > base*1.5) {
		t.Errorf("physical_dmg_ +100%%: %v vs base %v", phys, base)
	}
	if !(flat > base) {
		t.Errorf("normal_dmgInc: %v vs base %v", flat, base)
	}
	if math.Abs(none-base) > 1e-6 {
		t.Errorf("burst_dmg_ changed normal attack damage: %v vs %v", none, base)
	}
	// 10% RES -> 0% RES: damage x 1/0.9
	if r := shred / base; math.Abs(r-1/0.9) > 0.01 {
		t.Errorf("res shred ratio %v, want %v", r, 1/0.9)
	}
	if again := soloRun(t, `osim_buff("phys"); osim_buff("phys");`); again != phys {
		t.Errorf("attaching twice should be idempotent: %v vs %v", again, phys)
	}
}

func TestUnknownBuffIsARunError(t *testing.T) {
	osim.Reset()
	_, err := runSeed(strings.Replace(soloCfg, "%BUFFS%", `osim_buff("nope");`, 1), 1)
	if err == nil || !strings.Contains(err.Error(), "unknown buff id") {
		t.Errorf("expected unknown buff error, got %v", err)
	}
}

const duoCfg = `
fischl char lvl=90/90 cons=0 talent=9,9,9;
fischl add weapon="dullblade" refine=1 lvl=90/90;
xingqiu char lvl=90/90 cons=0 talent=9,9,9;
xingqiu add weapon="dullblade" refine=1 lvl=90/90;
target lvl=100 resist=0.1 pos=0,2.4 radius=1;
options iteration=1 duration=20;
active fischl;
`

func TestTriggeredBuffMechanics(t *testing.T) {
	defer osim.Reset()
	mustRegister(t, osim.Content{Buffs: []osim.Buff{{
		ID: "trig", Scope: "team", AppliesTo: osim.Selector{Kind: "element", Element: "electro"},
		Effects: []osim.Effect{
			{Stat: "atk_", Value: 20},
			{Stat: "critRate_", Value: 10, Window: &osim.Window{FromS: 0, ToS: 1}},
		},
		Timing: osim.Timing{
			Kind:      "triggered",
			Trigger:   &osim.Trigger{Event: "burst", By: osim.Selector{Kind: "element", Element: "electro"}},
			DurationS: 3, CooldownS: 1, MaxStacks: 2, Refresh: "reset",
		},
	}}})
	c := newCore(t, duoCfg)
	fischl, xq := c.Player.ByIndex(0), c.Player.ByIndex(1)
	baseAtk, baseCR := fischl.Stat(attributes.ATKP), fischl.Stat(attributes.CR)
	xqAtk := xq.Stat(attributes.ATKP)
	if ok, err := osim.Attach(c, "trig", "", -1); err != nil || !ok {
		t.Fatal(err)
	}
	near := func(a, b float64) bool { return math.Abs(a-b) < 1e-9 }

	c.Player.SetActive(1) // xingqiu (hydro) bursting does not trigger
	c.Events.Emit(event.OnBurst)
	if !near(fischl.Stat(attributes.ATKP), baseAtk) {
		t.Fatal("hydro burst triggered an electro-only trigger")
	}
	c.Player.SetActive(0)
	c.Events.Emit(event.OnBurst)
	if !near(fischl.Stat(attributes.ATKP), baseAtk+0.2) || !near(fischl.Stat(attributes.CR), baseCR+0.1) {
		t.Fatalf("after trigger: atk%% %v cr %v", fischl.Stat(attributes.ATKP), fischl.Stat(attributes.CR))
	}
	if !near(xq.Stat(attributes.ATKP), xqAtk) {
		t.Error("hydro member received an electro-only buff")
	}
	advance(c, 30) // on cooldown: no second stack
	c.Events.Emit(event.OnBurst)
	if !near(fischl.Stat(attributes.ATKP), baseAtk+0.2) {
		t.Errorf("trigger during cooldown added a stack: %v", fischl.Stat(attributes.ATKP))
	}
	advance(c, 40) // frame ~71: window of the first activation is over
	if !near(fischl.Stat(attributes.CR), baseCR) {
		t.Errorf("window effect still active after 1s: %v", fischl.Stat(attributes.CR))
	}
	c.Events.Emit(event.OnBurst) // second stack, reset: window opens again
	if !near(fischl.Stat(attributes.ATKP), baseAtk+0.4) || !near(fischl.Stat(attributes.CR), baseCR+0.2) {
		t.Errorf("two stacks: atk%% %v cr %v", fischl.Stat(attributes.ATKP), fischl.Stat(attributes.CR))
	}
	advance(c, 181)
	if !near(fischl.Stat(attributes.ATKP), baseAtk) {
		t.Errorf("buff did not expire: %v", fischl.Stat(attributes.ATKP))
	}
	advance(c, 60)
	c.Events.Emit(event.OnBurst) // after expiry stacks start over at 1
	if !near(fischl.Stat(attributes.ATKP), baseAtk+0.2) {
		t.Errorf("restart after expiry: %v", fischl.Stat(attributes.ATKP))
	}
}

func TestActiveOnlyAndTargetOverride(t *testing.T) {
	defer osim.Reset()
	mustRegister(t, osim.Content{Buffs: []osim.Buff{
		{ID: "act", Scope: "team", AppliesTo: osim.Selector{Kind: "active"}, Effects: []osim.Effect{{Stat: "eleMas", Value: 100}}, Timing: osim.Timing{Kind: "permanent"}},
		permanent("em", "eleMas", 50),
	}})
	c := newCore(t, duoCfg)
	fischl, xq := c.Player.ByIndex(0), c.Player.ByIndex(1)
	if _, err := osim.Attach(c, "act", "", -1); err != nil {
		t.Fatal(err)
	}
	if _, err := osim.Attach(c, "em", "xingqiu", -1); err != nil {
		t.Fatal(err)
	}
	if fischl.Stat(attributes.EM) != 100 || xq.Stat(attributes.EM) != 50 {
		t.Errorf("fischl active: em %v / %v, want 100 / 50", fischl.Stat(attributes.EM), xq.Stat(attributes.EM))
	}
	c.Player.SetActive(1)
	if fischl.Stat(attributes.EM) != 0 || xq.Stat(attributes.EM) != 150 {
		t.Errorf("xingqiu active: em %v / %v, want 0 / 150", fischl.Stat(attributes.EM), xq.Stat(attributes.EM))
	}
	if _, err := osim.Attach(c, "em", "zhongli", -1); err != nil {
		t.Errorf("a character not on the team should attach to nobody, got %v", err)
	}
	if _, err := osim.Attach(c, "em", "notacharacter", -1); err == nil {
		t.Error("unknown target accepted")
	}
}

func TestEnemyDebuffTriggered(t *testing.T) {
	defer osim.Reset()
	mustRegister(t, osim.Content{Debuffs: []osim.Buff{{
		ID: "shred", AppliesTo: osim.Selector{Kind: "all"},
		Effects: []osim.Effect{{Stat: "electro_res_shred_", Value: 20}, {Stat: "def_shred_", Value: 10, Window: &osim.Window{FromS: 1, ToS: 2}}},
		Timing: osim.Timing{
			Kind:      "triggered",
			Trigger:   &osim.Trigger{Event: "skill", By: osim.Selector{Kind: "character", Character: "Fischl"}},
			DurationS: 3,
		},
	}}})
	c := newCore(t, duoCfg)
	if _, err := osim.Attach(c, "shred", "", -1); err != nil {
		t.Fatal(err)
	}
	e := c.Combat.Enemies()[0].(info.Enemy)
	c.Player.SetActive(0)
	c.Events.Emit(event.OnSkill)
	if !e.ResistModIsActive("osim-shred-e0-electro") {
		t.Error("electro res shred not applied")
	}
	if e.DefModIsActive("osim-shred-e1") {
		t.Error("windowed def shred applied before its window")
	}
	advance(c, 61)
	if !e.DefModIsActive("osim-shred-e1") {
		t.Error("windowed def shred not applied in its window")
	}
	advance(c, 60)
	if e.DefModIsActive("osim-shred-e1") {
		t.Error("windowed def shred still active after its window")
	}
	advance(c, 70)
	if e.ResistModIsActive("osim-shred-e0-electro") {
		t.Error("res shred did not expire")
	}
}

func TestPassiveBuffByConstellation(t *testing.T) {
	defer osim.Reset()
	var content osim.Content
	if err := json.Unmarshal([]byte(readFile(t, "testdata/content.json")), &content); err != nil {
		t.Fatal(err)
	}
	content.Characters[0].Passives = []osim.Passive{{Key: "C2", BuffID: "beta-hero-a4"}}
	mustRegister(t, content)
	cfg := strings.ReplaceAll(readFile(t, "testdata/team.txt"), "osim_buff(", "# osim_buff(")
	for cons, want := range map[int]float64{0: 0, 2: 0.1} {
		c := newCore(t, strings.Replace(cfg, "osimcustom1 char lvl=90/90 cons=0", "osimcustom1 char lvl=90/90 cons="+string(rune('0'+cons)), 1))
		ch := c.Player.ByIndex(0)
		base := 0.05 + 0.311 + 0.3
		if got := ch.Stat(attributes.CR) - base; math.Abs(got-want) > 1e-9 {
			t.Errorf("cons %v: passive crit rate %v, want %v", cons, got, want)
		}
	}
}

func TestSelfPassiveOncePerOwner(t *testing.T) {
	defer osim.Reset()
	var content osim.Content
	if err := json.Unmarshal([]byte(readFile(t, "testdata/content.json")), &content); err != nil {
		t.Fatal(err)
	}
	second := content.Characters[0]
	second.Slot, second.ID = 2, "beta-hero-2"
	content.Characters = append(content.Characters, second)
	content.Buffs = append(content.Buffs, osim.Buff{
		ID: "self-em", Scope: "character", AppliesTo: osim.Selector{Kind: "self"},
		Effects: []osim.Effect{{Stat: "eleMas", Value: 100}}, Timing: osim.Timing{Kind: "permanent"},
	})
	for i := range content.Characters {
		content.Characters[i].Passives = []osim.Passive{{Key: "A1", BuffID: "self-em"}}
	}
	mustRegister(t, content)
	c := newCore(t, `
osimcustom1 char lvl=90/90 cons=0 talent=9,9,9;
osimcustom1 add weapon="dullblade" refine=1 lvl=90/90;
osimcustom2 char lvl=90/90 cons=0 talent=9,9,9;
osimcustom2 add weapon="dullblade" refine=1 lvl=90/90;
target lvl=100 resist=0.1;
active osimcustom1;
`)
	for i := range 2 {
		if em := c.Player.ByIndex(i).Stat(attributes.EM); em != 100 {
			t.Errorf("custom character %v: em %v, want 100", i+1, em)
		}
	}
	// a plain osim_buff call of a self buff has no owner: it attaches to nobody
	if ok, err := osim.Attach(c, "self-em", "", -1); err != nil || !ok {
		t.Errorf("attach without owner: %v %v", ok, err)
	}
	if em := c.Player.ByIndex(0).Stat(attributes.EM); em != 100 {
		t.Errorf("em changed to %v", em)
	}
}

// The three readings of "+25%": talent multiplier (mv_), the common DMG bonus (dmg_), and a
// separate multiplier (specialDmg_ = Elevation). With +100% physical DMG already on, a DMG bonus
// adds to it (×2.25/2), the other two multiply the hit (×1.25).
func TestMVAndSeparateMultiplier(t *testing.T) {
	defer osim.Reset()
	mustRegister(t, osim.Content{
		Buffs: []osim.Buff{
			permanent("phys", "physical_dmg_", 100),
			permanent("mv", "mv_", 25),
			permanent("bonus", "dmg_", 25),
			permanent("special", "specialDmg_", 25),
			permanent("burstmv", "burst_mv_", 25), // keqing only attacks: no effect
			permanent("flat", "normal_dmgInc", 1000),
		},
	})
	base := soloRun(t, `osim_buff("phys");`)
	ratio := func(buffs string) float64 { return soloRun(t, `osim_buff("phys"); `+buffs) / base }
	if r := ratio(`osim_buff("mv");`); math.Abs(r-1.25) > 1e-9 {
		t.Errorf("mv_ 25: ratio %v, want 1.25", r)
	}
	if r := ratio(`osim_buff("special");`); math.Abs(r-1.25) > 1e-9 {
		t.Errorf("specialDmg_ 25: ratio %v, want 1.25", r)
	}
	if r := ratio(`osim_buff("bonus");`); math.Abs(r-2.25/2) > 1e-9 {
		t.Errorf("dmg_ 25: ratio %v, want 1.125", r)
	}
	if r := ratio(`osim_buff("burstmv");`); math.Abs(r-1) > 1e-9 {
		t.Errorf("burst_mv_ changed normal attacks: ratio %v", r)
	}
	// flat DMG is not part of the talent multiplier but is part of the final damage
	flat := soloRun(t, `osim_buff("phys"); osim_buff("flat");`)
	mvFlat := soloRun(t, `osim_buff("phys"); osim_buff("flat"); osim_buff("mv");`)
	spFlat := soloRun(t, `osim_buff("phys"); osim_buff("flat"); osim_buff("special");`)
	if !(mvFlat < spFlat) || math.Abs(spFlat/flat-1.25) > 1e-9 {
		t.Errorf("with flat DMG: mv %v, special %v (want special = flat ×1.25 = %v)", mvFlat, spFlat, flat*1.25)
	}
}
