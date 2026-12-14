package osim_test

// Tests of the 0.5.0 buff fields: { region } selectors, requires, stackKey, trigger alsoOn /
// move, timing.refreshOn.

import (
	"errors"
	"fmt"
	"math"
	"strings"
	"testing"

	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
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

func memberLines(names ...string) string {
	var b strings.Builder
	for _, n := range names {
		b.WriteString(n + " char lvl=90/90 cons=0 talent=9,9,9;\n")
		b.WriteString(n + ` add weapon="dullblade" refine=1 lvl=90/90;` + "\n")
	}
	return b.String()
}

// teamCfg is a config without a script: four members, the first one active.
func teamCfg(names ...string) string {
	return memberLines(names...) + `
target lvl=100 resist=0.1 pos=0,2.4 radius=1;
options iteration=1 duration=20;
active ` + names[0] + ";\n"
}

func near(a, b float64) bool { return math.Abs(a-b) < 1e-9 }

func mustRegisterJSON(t *testing.T, doc string) {
	t.Helper()
	if err := osim.RegisterJSON([]byte(doc)); err != nil {
		t.Fatal(err)
	}
}

func mustAttach(t *testing.T, c *core.Core, ids ...string) {
	t.Helper()
	for _, id := range ids {
		if _, err := osim.Attach(c, id, "", -1); err != nil {
			t.Fatal(err)
		}
	}
}

// statDeltas returns a function giving each member's stat minus its value now.
func statDeltas(c *core.Core, s attributes.Stat) func() []float64 {
	chars := c.Player.Chars()
	base := make([]float64, len(chars))
	for i, ch := range chars {
		base[i] = ch.Stat(s)
	}
	return func() []float64 {
		out := make([]float64, len(chars))
		for i, ch := range chars {
			out[i] = ch.Stat(s) - base[i]
		}
		return out
	}
}

func wantDeltas(t *testing.T, label string, got, want []float64) {
	t.Helper()
	for i := range want {
		if !near(got[i], want[i]) {
			t.Errorf("%v: deltas %v, want %v", label, got, want)
			return
		}
	}
}

func skillHit(c *core.Core, actor int, tag attacks.AttackTag) {
	atk := &info.AttackEvent{Info: info.AttackInfo{ActorIndex: actor, AttackTag: tag, Element: attributes.Pyro}}
	c.Events.Emit(event.OnEnemyDamage, c.Combat.Enemies()[0], atk, 100.0, false)
}

func TestRegionAppliesTo(t *testing.T) {
	defer osim.Reset()
	mustRegisterJSON(t, `{"buffs": [
		{"id": "liyue", "scope": "team", "appliesTo": {"region": "Liyue"}, "effects": [{"stat": "eleMas", "value": 100}], "timing": {"kind": "permanent"}},
		{"id": "nodkrai", "scope": "team", "appliesTo": {"region": "nodKrai"}, "effects": [{"stat": "eleMas", "value": 10}], "timing": {"kind": "permanent"}}
	]}`)

	// keqing, xiangling, xingqiu are Liyue; bennett is Mondstadt
	c := newCore(t, teamCfg("keqing", "xiangling", "bennett", "xingqiu"))
	em := statDeltas(c, attributes.EM)
	mustAttach(t, c, "liyue", "nodkrai")
	wantDeltas(t, "liyue team", em(), []float64{100, 100, 0, 100})

	// Zibai counts as Liyue and Nod-Krai, Aino is Nod-Krai only
	c = newCore(t, teamCfg("zibai", "aino", "bennett", "keqing"))
	em = statDeltas(c, attributes.EM)
	mustAttach(t, c, "liyue", "nodkrai")
	wantDeltas(t, "zibai team", em(), []float64{110, 10, 0, 100})
}

func TestCustomCharacterHasNoRegion(t *testing.T) {
	defer osim.Reset()
	content := mustContent(t) // osimcustom1 with template keqing (Liyue)
	content.Buffs = append(content.Buffs, osim.Buff{
		ID: "liyue", Scope: "team", AppliesTo: osim.Selector{Kind: "region", Region: "liyue"},
		Effects: []osim.Effect{{Stat: "eleMas", Value: 100}}, Timing: osim.Timing{Kind: "permanent"},
	})
	mustRegister(t, content)
	c := newCore(t, teamCfg("osimcustom1", "keqing"))
	em := statDeltas(c, attributes.EM)
	mustAttach(t, c, "liyue")
	wantDeltas(t, "custom + keqing", em(), []float64{0, 100})
}

func mustContent(t *testing.T) osim.Content {
	t.Helper()
	c, err := osim.ParseContent([]byte(readFile(t, "testdata/content.json")))
	if err != nil {
		t.Fatal(err)
	}
	return *c
}

func TestRequires(t *testing.T) {
	defer osim.Reset()
	mustRegisterJSON(t, `{"buffs": [
		{"id": "perm", "scope": "team", "appliesTo": "all", "effects": [{"stat": "eleMas", "value": 50}],
		 "timing": {"kind": "permanent"}, "requires": {"region": "liyue", "atLeast": 2}},
		{"id": "trig", "scope": "team", "appliesTo": "all", "effects": [{"stat": "atk_", "value": 20}],
		 "timing": {"kind": "triggered", "trigger": {"event": "skill", "by": "any"}, "durationS": 5, "cooldownS": 0, "maxStacks": 1, "refresh": "reset"},
		 "requires": {"region": "liyue", "atLeast": 2}}
	]}`)

	// two Liyue members: met
	c := newCore(t, teamCfg("xiangling", "keqing", "bennett", "fischl"))
	em, atk := statDeltas(c, attributes.EM), statDeltas(c, attributes.ATKP)
	mustAttach(t, c, "perm", "trig")
	c.Events.Emit(event.OnSkill)
	wantDeltas(t, "2 liyue em", em(), []float64{50, 50, 50, 50})
	wantDeltas(t, "2 liyue atk", atk(), []float64{0.2, 0.2, 0.2, 0.2})

	// one Liyue member: the buffs do nothing
	c = newCore(t, teamCfg("xiangling", "sucrose", "bennett", "fischl"))
	em, atk = statDeltas(c, attributes.EM), statDeltas(c, attributes.ATKP)
	for _, id := range []string{"perm", "trig"} {
		if ok, err := osim.Attach(c, id, "", -1); err != nil || !ok {
			t.Fatalf("attach %v: %v %v", id, ok, err)
		}
		if ok, _ := osim.Attach(c, id, "", -1); ok {
			t.Errorf("%v: an inactive buff attached twice", id)
		}
	}
	c.Events.Emit(event.OnSkill)
	wantDeltas(t, "1 liyue em", em(), []float64{0, 0, 0, 0})
	wantDeltas(t, "1 liyue atk", atk(), []float64{0, 0, 0, 0})
}

func TestTriggerAlsoOnAndRegionBy(t *testing.T) {
	defer osim.Reset()
	mustRegisterJSON(t, `{"buffs": [
		{"id": "t", "scope": "team", "appliesTo": "all", "effects": [{"stat": "atk_", "value": 20}],
		 "timing": {"kind": "triggered", "trigger": {"event": "skill", "alsoOn": ["burst", "skill"], "by": {"region": "liyue"}},
		            "durationS": 1, "cooldownS": 0, "maxStacks": 1, "refresh": "reset"}}
	]}`)
	c := newCore(t, teamCfg("keqing", "bennett"))
	atk := statDeltas(c, attributes.ATKP)
	mustAttach(t, c, "t")
	check := func(label string, want float64) {
		t.Helper()
		wantDeltas(t, label, atk(), []float64{want, want})
	}

	c.Player.SetActive(1) // bennett is not Liyue
	c.Events.Emit(event.OnSkill)
	c.Events.Emit(event.OnBurst)
	check("bennett skill/burst", 0)

	c.Player.SetActive(0)
	c.Events.Emit(event.OnAttack)
	check("keqing normal attack (not an event of the trigger)", 0)
	c.Events.Emit(event.OnSkill)
	check("keqing skill", 0.2)
	advance(c, 61)
	check("expired", 0)
	c.Events.Emit(event.OnBurst)
	check("keqing burst (alsoOn)", 0.2)
}

func TestTriggerMoveFilter(t *testing.T) {
	defer osim.Reset()
	mustRegisterJSON(t, `{"buffs": [
		{"id": "t", "scope": "team", "appliesTo": "all", "effects": [{"stat": "atk_", "value": 20}],
		 "timing": {"kind": "triggered", "trigger": {"event": "damage", "by": {"character": "xiangling"}, "move": "skill"},
		            "durationS": 1, "cooldownS": 0, "maxStacks": 1, "refresh": "reset"}}
	]}`)
	c := newCore(t, teamCfg("xiangling", "bennett"))
	atk := statDeltas(c, attributes.ATKP)
	mustAttach(t, c, "t")

	skillHit(c, 0, attacks.AttackTagNormal)
	skillHit(c, 0, attacks.AttackTagElementalBurst)
	skillHit(c, 1, attacks.AttackTagElementalArt) // bennett's skill: not by xiangling
	wantDeltas(t, "other hits", atk(), []float64{0, 0})
	skillHit(c, 0, attacks.AttackTagElementalArtHold)
	wantDeltas(t, "xiangling skill (hold tag)", atk(), []float64{0.2, 0.2})
	advance(c, 61)
	skillHit(c, 0, attacks.AttackTagElementalArt)
	wantDeltas(t, "xiangling skill", atk(), []float64{0.2, 0.2})
}

func TestRefreshOn(t *testing.T) {
	defer osim.Reset()
	mustRegisterJSON(t, `{"buffs": [
		{"id": "r", "scope": "team", "appliesTo": "all",
		 "effects": [{"stat": "atk_", "value": 10}, {"stat": "critRate_", "value": 10, "window": {"fromS": 0, "toS": 1}}],
		 "timing": {"kind": "triggered", "trigger": {"event": "burst", "by": "any"},
		            "durationS": 3, "cooldownS": 1, "maxStacks": 2, "refresh": "reset",
		            "refreshOn": {"event": "damage", "by": "any", "move": "skill"}}}
	]}`)
	c := newCore(t, teamCfg("xiangling", "bennett"))
	atk, cr := statDeltas(c, attributes.ATKP), statDeltas(c, attributes.CR)
	mustAttach(t, c, "r")
	check := func(label string, wantAtk, wantCR float64) {
		t.Helper()
		wantDeltas(t, label+" atk", atk(), []float64{wantAtk, wantAtk})
		wantDeltas(t, label+" cr", cr(), []float64{wantCR, wantCR})
	}

	skillHit(c, 0, attacks.AttackTagElementalArt)
	check("refresh while inactive", 0, 0)

	c.Events.Emit(event.OnBurst) // f0: 1 stack until f0+180, cooldown until f0+60
	check("triggered", 0.1, 0.1)
	advance(c, 120)
	skillHit(c, 0, attacks.AttackTagElementalArt) // f0+120: expiry f0+300, no stack, window not restarted
	check("refreshed", 0.1, 0)
	advance(c, 100)
	check("past the first expiry", 0.1, 0)

	c.Events.Emit(event.OnBurst) // f0+220: the refresh started no cooldown → second stack, expiry f0+400, cooldown until f0+280
	check("second stack", 0.2, 0.2)
	advance(c, 30)
	skillHit(c, 0, attacks.AttackTagElementalArt) // f0+250, on cooldown: refresh still works → expiry f0+430
	advance(c, 170)
	check("refreshed during cooldown", 0.2, 0)
	advance(c, 11)
	check("expired", 0, 0)
	skillHit(c, 0, attacks.AttackTagElementalArt)
	check("refresh after expiry", 0, 0)
}

func TestStackKey(t *testing.T) {
	defer osim.Reset()
	team := func(id, wearer, stackKey string) osim.Buff {
		return osim.Buff{
			ID: id, Scope: "team", AppliesTo: osim.Selector{Kind: "all"},
			Effects: []osim.Effect{{Stat: "dmg_", Value: 30}, {Stat: "res_shred_", Value: 10}},
			Timing: osim.Timing{
				Kind:      "triggered",
				Trigger:   &osim.Trigger{Event: "skill", By: osim.Selector{Kind: "character", Character: wearer}},
				DurationS: 7, MaxStacks: 1, Refresh: "reset",
			},
			StackKey: stackKey,
		}
	}
	mustRegister(t, osim.Content{Buffs: []osim.Buff{
		team("a@keqing", "keqing", "set.4.1"),
		team("a@xiangling", "xiangling", "set.4.1"),
		team("b@xiangling", "xiangling", "other"),
		{ID: "p1", Scope: "team", AppliesTo: osim.Selector{Kind: "all"}, Effects: []osim.Effect{{Stat: "eleMas", Value: 40}}, Timing: osim.Timing{Kind: "permanent"}, StackKey: "p"},
		{ID: "p2", Scope: "team", AppliesTo: osim.Selector{Kind: "all"}, Effects: []osim.Effect{{Stat: "eleMas", Value: 40}}, Timing: osim.Timing{Kind: "permanent"}, StackKey: "p"},
	}})

	c := newCore(t, teamCfg("keqing", "xiangling"))
	dmg, em := statDeltas(c, attributes.DmgP), statDeltas(c, attributes.EM)
	mustAttach(t, c, "a@keqing", "a@xiangling", "p1", "p2")
	wantDeltas(t, "same stack key, permanent", em(), []float64{40, 40})

	c.Player.SetActive(0)
	c.Events.Emit(event.OnSkill)
	wantDeltas(t, "keqing's", dmg(), []float64{0.3, 0.3})
	advance(c, 60)
	c.Player.SetActive(1)
	c.Events.Emit(event.OnSkill) // both active now: the same key, the most recent wins
	wantDeltas(t, "both, same stack key", dmg(), []float64{0.3, 0.3})
	e := c.Combat.Enemies()[0].(info.Enemy)
	if !e.ResistModIsActive("osim-stack-set.4.1-e0-pyro") || e.ResistModIsActive("osim-a@keqing-e0-pyro") {
		t.Error("enemy mods do not use the stack key")
	}
	// the most recent application ends 7s after xiangling's skill
	advance(c, 7*60-1)
	wantDeltas(t, "before xiangling's expiry", dmg(), []float64{0.3, 0.3})
	advance(c, 1)
	wantDeltas(t, "after xiangling's expiry", dmg(), []float64{0, 0})

	// a different stack key stacks
	c = newCore(t, teamCfg("keqing", "xiangling"))
	dmg = statDeltas(c, attributes.DmgP)
	mustAttach(t, c, "a@keqing", "b@xiangling")
	c.Events.Emit(event.OnSkill)
	c.Player.SetActive(1)
	c.Events.Emit(event.OnSkill)
	wantDeltas(t, "different stack keys", dmg(), []float64{0.6, 0.6})
}

func TestNewFieldValidation(t *testing.T) {
	defer osim.Reset()
	trig := `"timing": {"kind": "triggered", "trigger": %TRIGGER%, "durationS": 5, "cooldownS": 0, "maxStacks": 1, "refresh": "reset"}`
	buff := func(extra string) string {
		return `{"id": "x", "scope": "team", "appliesTo": "all", "effects": [{"stat": "atk_", "value": 10}], ` + extra + `}`
	}
	withTrigger := func(tr string) string { return buff(strings.Replace(trig, "%TRIGGER%", tr, 1)) }
	cases := []struct{ name, buff, want string }{
		{"bad region appliesTo", strings.Replace(buff(`"timing": {"kind": "permanent"}`), `"all"`, `{"region": "atlantis"}`, 1), `appliesTo: unknown region "atlantis"`},
		{"bad region by", withTrigger(`{"event": "skill", "by": {"region": "teyvat"}}`), `trigger.by: unknown region "teyvat"`},
		{"requires region", buff(`"timing": {"kind": "permanent"}, "requires": {"region": "khaenriah", "atLeast": 2}`), `requires: unknown region "khaenriah"`},
		{"requires atLeast 0", buff(`"timing": {"kind": "permanent"}, "requires": {"region": "liyue", "atLeast": 0}`), "requires.atLeast must be 1-4, got 0"},
		{"requires atLeast 5", buff(`"timing": {"kind": "permanent"}, "requires": {"region": "liyue", "atLeast": 5}`), "requires.atLeast must be 1-4, got 5"},
		{"move with a non-damage event", withTrigger(`{"event": "skill", "by": "any", "move": "skill"}`), `trigger.move only works with damage or reaction events, got "skill"`},
		{"move with a non-damage alsoOn", withTrigger(`{"event": "damage", "alsoOn": ["burst"], "by": "any", "move": "skill"}`), `trigger.move only works with damage or reaction events, got "burst"`},
		{"unknown move", withTrigger(`{"event": "damage", "by": "any", "move": "dash"}`), `trigger.move: unknown move "dash"`},
		{"unknown alsoOn", withTrigger(`{"event": "skill", "alsoOn": ["dash"], "by": "any"}`), `unknown trigger.alsoOn event "dash"`},
		{"refreshOn on a permanent buff", buff(`"timing": {"kind": "permanent", "refreshOn": {"event": "damage", "by": "any"}}`), "refreshOn needs a triggered buff"},
		{"refreshOn event", buff(`"timing": {"kind": "triggered", "trigger": {"event": "skill", "by": "any"}, "durationS": 5, "refreshOn": {"event": "hit", "by": "any"}}`), `unknown refreshOn event "hit"`},
		{"refreshOn by active", buff(`"timing": {"kind": "triggered", "trigger": {"event": "skill", "by": "any"}, "durationS": 5, "refreshOn": {"event": "skill", "by": "active"}}`), "refreshOn.by cannot be active"},
		{"refreshOn move", buff(`"timing": {"kind": "triggered", "trigger": {"event": "skill", "by": "any"}, "durationS": 5, "refreshOn": {"event": "burst", "by": "any", "move": "skill"}}`), `refreshOn.move only works with damage or reaction events, got "burst"`},
		{"refreshOn reaction", buff(`"timing": {"kind": "triggered", "trigger": {"event": "skill", "by": "any"}, "durationS": 5, "refreshOn": {"event": "reaction", "by": "any", "reaction": "boil"}}`), `refreshOn: unknown reaction "boil"`},
	}
	for _, tc := range cases {
		err := osim.RegisterJSON([]byte(`{"buffs": [` + tc.buff + `]}`))
		var ce *osim.ContentError
		if !errors.As(err, &ce) || len(ce.Items) != 1 || ce.Items[0].Kind != "buff" || !strings.Contains(ce.Items[0].Message, tc.want) {
			t.Errorf("%v: got %v, want a buff error with %q", tc.name, err, tc.want)
		}
	}
	// a selector object with two keys is a JSON error of the whole document
	for _, sel := range []string{`{"region": "liyue", "element": "pyro"}`, `{"region": "liyue", "character": "keqing"}`, `{"element": "pyro", "character": "keqing"}`} {
		err := osim.RegisterJSON([]byte(`{"buffs": [` + strings.Replace(buff(`"timing": {"kind": "permanent"}`), `"all"`, sel, 1) + `]}`))
		var ce *osim.ContentError
		if !errors.As(err, &ce) || ce.Items[0].Kind != "content" || !strings.Contains(err.Error(), "selector takes only one of element, character or region") {
			t.Errorf("selector %v: %v", sel, err)
		}
	}
	// the valid forms register
	mustRegisterJSON(t, `{"buffs": [`+withTrigger(`{"event": "reaction", "alsoOn": ["damage", "reaction"], "reaction": "melt", "by": {"region": "fontaine"}, "move": "charged"}`)+`]}`)
}

// ---------- end to end: a beta artifact set like GI 7.4 "Empyrean Sojourn" ----------

// empyrean is the content the Workshop writes for one wearer of the set (2pc + 4pc, the 4pc
// team group with region, requires, stackKey, alsoOn, refreshOn and move). stackKey is the
// 4pc team group's.
func empyrean(wearer, stackKey string) string {
	return strings.NewReplacer("%W%", wearer, "%SK%", stackKey).Replace(`
	{"id": "empyrean.2.0@%W%", "scope": "character", "appliesTo": {"character": "%W%"},
	 "effects": [{"stat": "enerRech_", "value": 20}], "timing": {"kind": "permanent"}},
	{"id": "empyrean.4.0@%W%", "scope": "character", "appliesTo": {"character": "%W%"},
	 "effects": [{"stat": "skill_dmg_", "value": 25}, {"stat": "burst_dmg_", "value": 25}], "timing": {"kind": "permanent"}},
	{"id": "empyrean.4.1@%W%", "scope": "team", "appliesTo": {"region": "liyue"},
	 "effects": [{"stat": "dmg_", "value": 30}],
	 "timing": {"kind": "triggered", "trigger": {"event": "skill", "alsoOn": ["burst"], "by": {"character": "%W%"}},
	            "durationS": 7, "cooldownS": 0, "maxStacks": 1, "refresh": "reset",
	            "refreshOn": {"event": "damage", "by": {"character": "%W%"}, "move": "skill"}},
	 "requires": {"region": "liyue", "atLeast": 2}, "stackKey": "%SK%"}`)
}

func empyreanLines(wearers ...string) string {
	var b strings.Builder
	for _, w := range wearers {
		for _, part := range []string{"2.0", "4.0", "4.1"} {
			b.WriteString(`osim_buff("empyrean.` + part + "@" + w + `");` + "\n")
		}
	}
	return b.String()
}

// empyreanCfg is a 60 s run of team (every member bursts and uses the skill when ready, the
// first one attacks in between) with the given osim_buff lines.
func empyreanCfg(team []string, buffLines string) string {
	var b strings.Builder
	b.WriteString(memberLines(team...))
	b.WriteString("target lvl=100 resist=0.1 pos=0,2.4 radius=1;\n")
	b.WriteString("energy every interval=480,720 amount=1;\n")
	b.WriteString("options iteration=1 duration=60 swap_delay=12;\n")
	b.WriteString("active " + team[0] + ";\n")
	b.WriteString(buffLines)
	b.WriteString("while 1 {\n")
	for _, n := range team {
		fmt.Fprintf(&b, "  if .%[1]v.burst.ready { %[1]v burst; }\n  if .%[1]v.skill.ready { %[1]v skill; }\n", n)
	}
	fmt.Fprintf(&b, "  %v attack:3;\n}\n", team[0])
	return b.String()
}

// runRecording runs one seeded iteration and records, at every damage event, the highest
// DMG% (gcsim dmg%) each member had so far.
func runRecording(t *testing.T, cfg string, seed int64) (stats.Result, map[string]float64) {
	t.Helper()
	file := ast.NewFile()
	simcfg, gcsl, err := simulator.Parse(file, cfg)
	if err != nil {
		t.Fatal(err)
	}
	c, err := simulation.NewCore(seed, false, simcfg)
	if err != nil {
		t.Fatal(err)
	}
	ev, err := eval.NewEvaluator(file, gcsl, c)
	if err != nil {
		t.Fatal(err)
	}
	sim, err := simulation.New(simcfg, ev, c)
	if err != nil {
		t.Fatal(err)
	}
	peak := map[string]float64{}
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		for _, ch := range c.Player.Chars() {
			k := ch.Base.Key.String()
			peak[k] = max(peak[k], ch.Stat(attributes.DmgP))
		}
	}, "test-peak-dmg")
	res, err := sim.Run()
	if err != nil {
		t.Fatal(err)
	}
	return res, peak
}

func empyreanRun(t *testing.T, team []string, wearers []string, stackKeys []string, withTeamPart bool, seed int64) (stats.Result, map[string]float64) {
	t.Helper()
	var items []string
	for i, w := range wearers {
		items = append(items, empyrean(w, stackKeys[i]))
	}
	mustRegisterJSON(t, `{"buffs": [`+strings.Join(items, ",")+`]}`)
	lines := empyreanLines(wearers...)
	if !withTeamPart {
		lines = strings.ReplaceAll(lines, `osim_buff("empyrean.4.1@`, `# osim_buff("empyrean.4.1@`)
	}
	return runRecording(t, empyreanCfg(team, lines), seed)
}

func charDamage(res stats.Result, i int) float64 {
	sum := 0.0
	for _, d := range res.Characters[i].DamageEvents {
		sum += d.Damage
	}
	return sum
}

func TestEmpyreanSojournShape(t *testing.T) {
	defer osim.Reset()
	team := []string{"xiangling", "xingqiu", "bennett", "keqing"} // 3 Liyue + Bennett (Mondstadt)
	const same = "empyrean.4"
	for seed := int64(1); seed <= 3; seed++ {
		// one wearer: the Liyue members get +30% DMG, Bennett nothing
		base, basePeak := empyreanRun(t, team, []string{"xiangling"}, []string{same}, false, seed)
		one, peak := empyreanRun(t, team, []string{"xiangling"}, []string{same}, true, seed)
		for _, k := range []string{"xiangling", "xingqiu", "keqing"} {
			if !near(basePeak[k], 0) || !near(peak[k], 0.3) {
				t.Errorf("seed %v, one wearer: %v peak dmg%% %v (without the team part %v), want 0.3", seed, k, peak[k], basePeak[k])
			}
		}
		if !near(peak["bennett"], 0) {
			t.Errorf("seed %v: bennett (not Liyue) got dmg%% %v", seed, peak["bennett"])
		}
		// the team part changes nothing but DMG: Bennett's damage is bit-identical, the others' grows
		if math.Float64bits(charDamage(base, 2)) != math.Float64bits(charDamage(one, 2)) {
			t.Errorf("seed %v: bennett's damage changed: %v vs %v", seed, charDamage(base, 2), charDamage(one, 2))
		}
		for _, i := range []int{0, 1, 3} {
			if !(charDamage(one, i) > charDamage(base, i)) {
				t.Errorf("seed %v: member %v damage %v not above %v", seed, i, charDamage(one, i), charDamage(base, i))
			}
		}

		// two wearers with the same stack key: never +60%
		_, peak = empyreanRun(t, team, []string{"xiangling", "keqing"}, []string{same, same}, true, seed)
		for _, k := range []string{"xiangling", "xingqiu", "keqing"} {
			if !near(peak[k], 0.3) {
				t.Errorf("seed %v, two wearers: %v peak dmg%% %v, want 0.3", seed, k, peak[k])
			}
		}
		// control: with different stack keys both are active at once at some point
		_, peak = empyreanRun(t, team, []string{"xiangling", "keqing"}, []string{same + "a", same + "b"}, true, seed)
		if !near(peak["xingqiu"], 0.6) {
			t.Errorf("seed %v, control: xingqiu peak dmg%% %v, want 0.6", seed, peak["xingqiu"])
		}
	}

	// Contract level 1 (one Liyue member): the team part does nothing, the wearer's own part works
	other := []string{"xiangling", "fischl", "bennett", "sucrose"}
	without, _ := empyreanRun(t, other, []string{"xiangling"}, []string{same}, false, 1)
	with, peak := empyreanRun(t, other, []string{"xiangling"}, []string{same}, true, 1)
	for k, v := range peak {
		if !near(v, 0) {
			t.Errorf("contract level 1: %v got dmg%% %v", k, v)
		}
	}
	if math.Float64bits(without.TotalDamage) != math.Float64bits(with.TotalDamage) {
		t.Errorf("contract level 1: damage %v vs %v without the team part", with.TotalDamage, without.TotalDamage)
	}
}
