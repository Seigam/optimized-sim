package osim_test

// Tests of the 0.6.0 buff additions: the energy effect, elemental_dmg_, and trigger.move /
// refreshOn.move as an array of moves.

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/osim"
)

// energies returns a function giving each member's energy minus its value now (energy is set to 0
// first so nothing is capped).
func energies(c *core.Core) func() []float64 {
	chars := c.Player.Chars()
	for _, ch := range chars {
		ch.Energy = 0
	}
	return func() []float64 {
		out := make([]float64, len(chars))
		for i, ch := range chars {
			out[i] = ch.Energy
		}
		return out
	}
}

func TestEnergyEffect(t *testing.T) {
	defer osim.Reset()
	mustRegisterJSON(t, `{"buffs": [
		{"id": "e", "scope": "character", "appliesTo": {"character": "xiangling"},
		 "effects": [{"stat": "energy", "value": 2, "window": {"fromS": 1, "toS": 2}}, {"stat": "atk_", "value": 10}],
		 "timing": {"kind": "triggered", "trigger": {"event": "damage", "by": "any", "move": ["normal", "charged", "plunging"]},
		            "durationS": 4, "cooldownS": 2, "maxStacks": 3, "refresh": "reset",
		            "refreshOn": {"event": "damage", "by": "any", "move": "skill"}}},
		{"id": "active", "scope": "team", "appliesTo": "active",
		 "effects": [{"stat": "energy", "value": 1.5}, {"stat": "energy", "value": 1}],
		 "timing": {"kind": "triggered", "trigger": {"event": "burst", "by": "any"}, "durationS": 1}}
	]}`)
	c := newCore(t, teamCfg("xiangling", "bennett"))
	en, atk := energies(c), statDeltas(c, attributes.ATKP)
	mustAttach(t, c, "e")

	skillHit(c, 1, attacks.AttackTagElementalArt) // not a listed move (and refreshOn while inactive)
	wantDeltas(t, "skill hit", en(), []float64{0, 0})
	skillHit(c, 1, attacks.AttackTagNormal) // bennett's normal attack: xiangling (the target) gets it
	wantDeltas(t, "first trigger energy", en(), []float64{2, 0})
	wantDeltas(t, "first trigger atk", atk(), []float64{0.1, 0})
	skillHit(c, 0, attacks.AttackTagExtra) // cooldown
	wantDeltas(t, "cooldown", en(), []float64{2, 0})
	advance(c, 60)
	skillHit(c, 0, attacks.AttackTagElementalArt) // refreshOn: no energy
	wantDeltas(t, "refreshOn", en(), []float64{2, 0})
	advance(c, 61)
	skillHit(c, 0, attacks.AttackTagPlunge) // second stack: energy is still 2 (not × stacks)
	wantDeltas(t, "second trigger energy", en(), []float64{4, 0})
	wantDeltas(t, "second trigger atk", atk(), []float64{0.2, 0})

	// appliesTo active: only the active member; two energy effects add up
	mustAttach(t, c, "active")
	c.Events.Emit(event.OnBurst)
	wantDeltas(t, "active only", en(), []float64{6.5, 0})
}

func TestEnergyValidation(t *testing.T) {
	defer osim.Reset()
	err := osim.RegisterJSON([]byte(`{"buffs": [
		{"id": "perm", "scope": "team", "appliesTo": "all", "effects": [{"stat": "energy", "value": 2}], "timing": {"kind": "permanent"}},
		{"id": "neg", "scope": "team", "appliesTo": "all", "effects": [{"stat": "energy", "value": -1}],
		 "timing": {"kind": "triggered", "trigger": {"event": "skill", "by": "any"}, "durationS": 1}},
		{"id": "enemy", "scope": "enemy", "appliesTo": "all", "effects": [{"stat": "energy", "value": 1}],
		 "timing": {"kind": "triggered", "trigger": {"event": "skill", "by": "any"}, "durationS": 1}}
	]}`))
	var ce *osim.ContentError
	if !errors.As(err, &ce) || len(ce.Items) != 3 {
		t.Fatalf("expected 3 items, got %v", err)
	}
	want := map[string]string{
		"perm":  "energy only works in triggered buffs",
		"neg":   "effect energy: value must be a finite number >= 0, got -1",
		"enemy": "scope enemy only takes enemy effects",
	}
	for _, it := range ce.Items {
		if !strings.Contains(it.Message, want[it.ID]) {
			t.Errorf("%v: %q does not contain %q", it.ID, it.Message, want[it.ID])
		}
	}
}

func TestElementalDmgBonus(t *testing.T) {
	defer osim.Reset()
	mustRegisterJSON(t, `{"buffs": [
		{"id": "p", "scope": "team", "appliesTo": "all", "effects": [{"stat": "elemental_dmg_", "value": 20}, {"stat": "atk_", "value": 5}],
		 "timing": {"kind": "permanent"}},
		{"id": "s", "scope": "team", "appliesTo": {"character": "bennett"}, "effects": [{"stat": "elemental_dmg_", "value": 10}],
		 "timing": {"kind": "triggered", "trigger": {"event": "skill", "by": "any"}, "durationS": 5, "maxStacks": 2}}
	]}`)
	c := newCore(t, teamCfg("xiangling", "bennett"))
	type watch struct {
		s    attributes.Stat
		want []float64
	}
	elements := []attributes.Stat{attributes.PyroP, attributes.HydroP, attributes.DendroP, attributes.ElectroP,
		attributes.CryoP, attributes.AnemoP, attributes.GeoP}
	deltas := map[attributes.Stat]func() []float64{}
	for _, s := range append(elements, attributes.PhyP, attributes.DmgP, attributes.ATKP) {
		deltas[s] = statDeltas(c, s)
	}
	check := func(label string, ws []watch) {
		t.Helper()
		for _, w := range ws {
			wantDeltas(t, label+" "+w.s.String(), deltas[w.s](), w.want)
		}
	}
	mustAttach(t, c, "p", "s")
	var ws []watch
	for _, s := range elements {
		ws = append(ws, watch{s, []float64{0.2, 0.2}})
	}
	ws = append(ws, watch{attributes.PhyP, []float64{0, 0}}, watch{attributes.DmgP, []float64{0, 0}}, watch{attributes.ATKP, []float64{0.05, 0.05}})
	check("permanent", ws)

	c.Events.Emit(event.OnSkill)
	c.Events.Emit(event.OnSkill)
	for i := range elements {
		ws[i].want = []float64{0.2, 0.4} // 2 stacks of 10% on bennett
	}
	check("triggered, 2 stacks", ws)
}

func TestMoveArray(t *testing.T) {
	defer osim.Reset()
	mustRegisterJSON(t, `{"buffs": [
		{"id": "m", "scope": "team", "appliesTo": "all", "effects": [{"stat": "atk_", "value": 20}],
		 "timing": {"kind": "triggered", "trigger": {"event": "damage", "alsoOn": ["reaction"], "by": "any", "move": ["Normal", "burst", "burst"]},
		            "durationS": 1, "cooldownS": 0, "maxStacks": 5, "refresh": "reset"}}
	]}`)
	c := newCore(t, teamCfg("xiangling", "bennett"))
	atk := statDeltas(c, attributes.ATKP)
	mustAttach(t, c, "m")
	for _, tag := range []attacks.AttackTag{attacks.AttackTagExtra, attacks.AttackTagPlunge, attacks.AttackTagElementalArt, attacks.AttackTagElementalArtHold} {
		skillHit(c, 0, tag)
	}
	wantDeltas(t, "other moves", atk(), []float64{0, 0})
	skillHit(c, 0, attacks.AttackTagNormal)
	skillHit(c, 1, attacks.AttackTagElementalBurst)
	wantDeltas(t, "normal + burst", atk(), []float64{0.4, 0.4})

	// JSON: a string stays a string, an array round-trips
	var tr osim.Trigger
	if err := json.Unmarshal([]byte(`{"event": "damage", "by": "any", "move": "skill"}`), &tr); err != nil || len(tr.Move) != 1 || tr.Move[0] != "skill" {
		t.Fatalf("string move: %+v %v", tr, err)
	}
	if b, _ := json.Marshal(tr.Move); string(b) != `"skill"` {
		t.Errorf("single move marshals as %s", b)
	}
	if err := json.Unmarshal([]byte(`{"event": "damage", "by": "any", "move": ""}`), &tr); err != nil || tr.Move != nil {
		t.Errorf("empty string move: %+v %v", tr.Move, err)
	}
	if err := json.Unmarshal([]byte(`{"event": "damage", "by": "any", "move": ["normal", "charged"]}`), &tr); err != nil || len(tr.Move) != 2 {
		t.Fatalf("array move: %+v %v", tr, err)
	}
	if b, _ := json.Marshal(tr.Move); string(b) != `["normal","charged"]` {
		t.Errorf("moves marshal as %s", b)
	}
	if err := json.Unmarshal([]byte(`{"event": "damage", "by": "any", "move": [1]}`), &tr); err == nil {
		t.Error("a number in the move array was accepted")
	}

	// validation: unknown moves (each named), non-damage events, refreshOn too
	err := osim.RegisterJSON([]byte(`{"buffs": [
		{"id": "bad", "scope": "team", "appliesTo": "all", "effects": [{"stat": "atk_", "value": 1}],
		 "timing": {"kind": "triggered", "trigger": {"event": "damage", "by": "any", "move": ["normal", "kick", "jab"]}, "durationS": 1}},
		{"id": "ev", "scope": "team", "appliesTo": "all", "effects": [{"stat": "atk_", "value": 1}],
		 "timing": {"kind": "triggered", "trigger": {"event": "skill", "by": "any", "move": ["skill"]}, "durationS": 1,
		            "refreshOn": {"event": "damage", "by": "any", "move": ["plunging", "dive"]}}}
	]}`))
	var ce *osim.ContentError
	if !errors.As(err, &ce) || len(ce.Items) != 2 {
		t.Fatalf("expected 2 items, got %v", err)
	}
	for _, want := range []string{
		`trigger.move: unknown move "kick" (normal, charged, plunging, skill, burst)`,
		`trigger.move: unknown move "jab"`,
		`trigger.move only works with damage or reaction events, got "skill"`,
		`refreshOn.move: unknown move "dive"`,
	} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error does not contain %q: %v", want, err)
		}
	}
}

// The beta signature polearm of Pingmo (GI 7.4 beta) as the app expresses its passive, on a Liyue
// wielder (Xiangling), R1: Adeptal Melody (skill/burst: ATK +20% for 20 s) and Adeptal Cadence
// (any party member's Normal/Charged/Plunging hit: Elemental DMG +20% for 4 s, once every 2 s) go
// to the whole party (the wielder is from Liyue); the 2 Energy per Cadence trigger is its own
// wielder-only group with the same trigger and cooldown.
const adeptalDoc = `{"buffs": [
	{"id": "sig.r1.0@xiangling", "scope": "team", "appliesTo": "all", "effects": [{"stat": "atk_", "value": 20}],
	 "timing": {"kind": "triggered", "trigger": {"event": "skill", "alsoOn": ["burst"], "by": {"character": "xiangling"}},
	            "durationS": 20, "cooldownS": 0, "maxStacks": 1, "refresh": "reset"}},
	{"id": "sig.r1.1@xiangling", "scope": "team", "appliesTo": "all", "effects": [{"stat": "elemental_dmg_", "value": 20}],
	 "timing": {"kind": "triggered", "trigger": {"event": "damage", "by": "any", "move": ["normal", "charged", "plunging"]},
	            "durationS": 4, "cooldownS": 2, "maxStacks": 1, "refresh": "reset"}},
	{"id": "sig.r1.2@xiangling", "scope": "character", "appliesTo": {"character": "xiangling"}, "effects": [{"stat": "energy", "value": 2}],
	 "timing": {"kind": "triggered", "trigger": {"event": "damage", "by": "any", "move": ["normal", "charged", "plunging"]},
	            "durationS": 4, "cooldownS": 2, "maxStacks": 1, "refresh": "reset"}}
]}`

func TestAdeptalPolearmShape(t *testing.T) {
	defer osim.Reset()
	mustRegisterJSON(t, adeptalDoc)
	c := newCore(t, teamCfg("xiangling", "keqing", "bennett", "xingqiu"))
	en, atk := energies(c), statDeltas(c, attributes.ATKP)
	pyro, electro, phys := statDeltas(c, attributes.PyroP), statDeltas(c, attributes.ElectroP), statDeltas(c, attributes.PhyP)
	mustAttach(t, c, "sig.r1.0@xiangling", "sig.r1.1@xiangling", "sig.r1.2@xiangling")
	all := func(v float64) []float64 { return []float64{v, v, v, v} }

	skillHit(c, 1, attacks.AttackTagElementalArt) // Keqing's skill hit: not a Cadence move
	wantDeltas(t, "skill hit", en(), all(0))
	skillHit(c, 1, attacks.AttackTagNormal) // Keqing's normal attack (off-field or not, any member)
	wantDeltas(t, "cadence energy", en(), []float64{2, 0, 0, 0})
	wantDeltas(t, "cadence pyro", pyro(), all(0.2))
	wantDeltas(t, "cadence electro", electro(), all(0.2))
	wantDeltas(t, "cadence physical", phys(), all(0))
	advance(c, 60)
	skillHit(c, 2, attacks.AttackTagPlunge) // inside the 2 s cooldown
	wantDeltas(t, "cooldown", en(), []float64{2, 0, 0, 0})
	advance(c, 61)
	skillHit(c, 3, attacks.AttackTagExtra)
	wantDeltas(t, "second cadence", en(), []float64{4, 0, 0, 0})
	advance(c, 241)
	wantDeltas(t, "cadence expired", pyro(), all(0))

	wantDeltas(t, "no melody yet", atk(), all(0))
	c.Events.Emit(event.OnSkill) // xiangling (active) uses her skill
	wantDeltas(t, "melody", atk(), all(0.2))
	advance(c, 20*60+1)
	wantDeltas(t, "melody expired", atk(), all(0))

	// a whole run with the buffs attached by script works and changes the result
	run := func(lines string) float64 {
		t.Helper()
		res, err := runSeed(memberLines("xiangling", "keqing", "bennett", "xingqiu")+`
target lvl=100 resist=0.1 pos=0,2.4 radius=1;
energy every interval=480,720 amount=1;
options iteration=1 duration=60 swap_delay=12;
active xiangling;
`+lines+`
while 1 { xiangling skill, burst, attack:3; keqing skill, attack:3, charge; bennett burst, skill; xingqiu burst, skill, attack:3; }
`, 3)
		if err != nil {
			t.Fatal(err)
		}
		return res.TotalDamage
	}
	without := run("")
	with := run(`osim_buff("sig.r1.0@xiangling"); osim_buff("sig.r1.1@xiangling"); osim_buff("sig.r1.2@xiangling");`)
	if !(with > without) {
		t.Errorf("total damage with the passive %v, without %v", with, without)
	}
}
