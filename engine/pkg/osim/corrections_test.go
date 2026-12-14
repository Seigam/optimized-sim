package osim_test

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
	"testing"

	"github.com/genshinsim/gcsim/pkg/catalog"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/osim"
	"github.com/genshinsim/gcsim/pkg/osim/tables"
)

func registerCorrections(t *testing.T, corrections string) {
	t.Helper()
	if err := osim.RegisterJSON([]byte(`{"corrections": ` + corrections + `}`)); err != nil {
		t.Fatal(err)
	}
}

func charByKey(t *testing.T, c *core.Core, k keys.Char) *character.CharWrapper {
	t.Helper()
	for _, ch := range c.Player.Chars() {
		if ch.Base.Key == k {
			return ch
		}
	}
	t.Fatalf("%v not on the team", k)
	return nil
}

func totalDamage(t *testing.T, cfg string, seed int64) float64 {
	t.Helper()
	res, err := runSeed(cfg, seed)
	if err != nil {
		t.Fatal(err)
	}
	return res.TotalDamage
}

// ---------- constellation switches ----------

const raidenCfg = `
raiden char lvl=90/90 cons=%CONS% talent=9,9,9;
raiden add weapon="beginnersprotector" refine=1 lvl=90/90;
raiden add stats atk=300 cr=0.5 cd=1;
target lvl=100 resist=0.1 pos=0,2.4 radius=1;
options iteration=1 duration=20 swap_delay=12;
active raiden;
raiden skill, burst;
while 1 { raiden attack; }
`

func raidenRun(t *testing.T, cons int) float64 {
	t.Helper()
	return totalDamage(t, strings.Replace(raidenCfg, "%CONS%", fmt.Sprint(cons), 1), 3)
}

func TestDisabledConsRaidenC2(t *testing.T) {
	defer osim.Reset()
	c1 := raidenRun(t, 1)
	c2 := raidenRun(t, 2)
	if c1 == c2 {
		t.Fatal("C2 should change Raiden's damage (DEF ignore during the burst)")
	}
	registerCorrections(t, `[{"character": "RaidenShogun", "disabledCons": [2]}]`)
	if off := raidenRun(t, 2); off != c1 {
		t.Errorf("C2 off at cons 2: %v, want the C1 result %v (C2 on: %v)", off, c1, c2)
	}
	// C3 (burst talent +3) off at cons 3 = cons 2
	registerCorrections(t, `[{"character": "raiden", "disabledCons": [3]}]`)
	if off := raidenRun(t, 3); off != c2 {
		t.Errorf("C3 off at cons 3: %v, want the C2 result %v", off, c2)
	}
	osim.Reset()
	if again := raidenRun(t, 2); again != c2 {
		t.Errorf("after reset: %v, want %v", again, c2)
	}
}

func TestDisabledConsTalentLevels(t *testing.T) {
	defer osim.Reset()
	cfg := strings.Replace(raidenCfg, "%CONS%", "6", 1)
	ch := charByKey(t, newCore(t, cfg), keys.RaidenShogun)
	if ch.TalentLvlBurst() != 11 || ch.TalentLvlSkill() != 11 || !ch.ConsOn(3) || !ch.ConsOn(5) {
		t.Fatalf("built-in C6: burst %v skill %v", ch.TalentLvlBurst(), ch.TalentLvlSkill())
	}
	registerCorrections(t, `[{"character": "raiden", "disabledCons": [3, 5]}]`)
	ch = charByKey(t, newCore(t, cfg), keys.RaidenShogun)
	if ch.TalentLvlBurst() != 8 || ch.TalentLvlSkill() != 8 {
		t.Errorf("C3/C5 off: burst %v skill %v, want 8 8", ch.TalentLvlBurst(), ch.TalentLvlSkill())
	}
	if ch.ConsOn(3) || ch.ConsOn(5) || !ch.ConsOn(4) || !ch.ConsOn(6) || ch.Base.Cons != 6 {
		t.Errorf("ConsOn: 3 %v 4 %v 5 %v 6 %v, cons %v", ch.ConsOn(3), ch.ConsOn(4), ch.ConsOn(5), ch.ConsOn(6), ch.Base.Cons)
	}
}

const bennettCfg = `
bennett char lvl=90/90 cons=%CONS% talent=9,9,9;
bennett add weapon="dullblade" refine=1 lvl=90/90;
keqing char lvl=90/90 cons=0 talent=9,9,9;
keqing add weapon="dullblade" refine=1 lvl=90/90;
keqing add stats atk=300 cr=0.5 cd=1;
target lvl=100 resist=0.1 pos=0,2.4 radius=1;
options iteration=1 duration=15 swap_delay=12;
active bennett;
bennett burst;
while 1 { keqing attack:5; }
`

func TestDisabledConsBennettC1(t *testing.T) {
	defer osim.Reset()
	run := func(cons int) float64 {
		return totalDamage(t, strings.Replace(bennettCfg, "%CONS%", fmt.Sprint(cons), 1), 5)
	}
	c0, c1 := run(0), run(1)
	if c0 == c1 {
		t.Fatal("C1 should change the team's damage (burst ATK bonus +20%)")
	}
	registerCorrections(t, `[{"character": "Bennett", "disabledCons": [1]}]`)
	if off := run(1); off != c0 {
		t.Errorf("C1 off at cons 1: %v, want the C0 result %v (C1 on: %v)", off, c0, c1)
	}
	// a correction for a character that is not on the team changes nothing
	registerCorrections(t, `[{"character": "Vesna", "disabledCons": [1, 2, 3, 4, 5, 6], "energyCost": 10}]`)
	if got := run(1); got != c1 {
		t.Errorf("correction of an absent character: %v, want %v", got, c1)
	}
}

// ---------- talent tables ----------

const vesnaCfg = `
vesna char lvl=90/90 cons=0 talent=9,9,9;
vesna add weapon="dullblade" refine=1 lvl=90/90;
vesna add stats atk=300 cr=0.5 cd=1;
target lvl=100 resist=0.1 pos=0,2.4 radius=1;
options iteration=1 duration=15 swap_delay=12;
active vesna;
vesna skill;
while 1 { vesna attack:3; }
`

func damageBySource(t *testing.T, cfg string, seed int64) map[string]float64 {
	t.Helper()
	res, err := runSeed(cfg, seed)
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]float64{}
	for _, d := range res.Characters[0].DamageEvents {
		out[d.Source] += d.Damage
	}
	return out
}

func scaled(rows [][]float64, f float64) [][]float64 {
	out := make([][]float64, len(rows))
	for i, r := range rows {
		out[i] = make([]float64, len(r))
		for j, v := range r {
			out[i][j] = v * f
		}
	}
	return out
}

func TestTableCorrectionDoublesPinionDamage(t *testing.T) {
	defer osim.Reset()
	before := damageBySource(t, vesnaCfg, 11)
	if before["Wind Pinion"] <= 0 {
		t.Fatalf("no Wind Pinion damage: %v", before)
	}
	tab := tables.Lookup(keys.Vesna, "pinion")
	if tab == nil {
		t.Fatal("vesna pinion table not registered")
	}
	builtin := tab.Builtin()
	doubled, _ := json.Marshal(scaled(builtin, 2)[0]) // pinion is a []float64: one row
	registerCorrections(t, `[{"character": "vesna", "tables": {"pinion": `+string(doubled)+`}}]`)
	after := damageBySource(t, vesnaCfg, 11)
	if r := after["Wind Pinion"] / before["Wind Pinion"]; math.Abs(r-2) > 1e-9 {
		t.Errorf("Wind Pinion damage ratio %v, want 2 (%v → %v)", r, before["Wind Pinion"], after["Wind Pinion"])
	}
	for src, v := range before {
		if src != "Wind Pinion" && after[src] != v {
			t.Errorf("%v changed: %v → %v", src, v, after[src])
		}
	}

	// a document without corrections restores the built-in values
	if err := osim.RegisterJSON([]byte(`{}`)); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(tab.Leaves()[0], builtin[0]) {
		t.Errorf("pinion not restored: %v", tab.Leaves()[0])
	}
	restored := damageBySource(t, vesnaCfg, 11)
	if restored["Wind Pinion"] != before["Wind Pinion"] {
		t.Errorf("after restore: %v, want %v", restored["Wind Pinion"], before["Wind Pinion"])
	}
}

func TestNestedTableCorrection(t *testing.T) {
	defer osim.Reset()
	tab := tables.Lookup(keys.RaidenShogun, "attack")
	if got := tab.Shape(); !slices.Equal(got, []int{5, 2, 15}) {
		t.Fatalf("raiden attack shape %v", got)
	}
	// same structure, every value 1.5: the whole ragged table round-trips
	var v [][][]float64
	for _, step := range tab.Value().([][][]float64) {
		var hits [][]float64
		for range step {
			hits = append(hits, slices.Repeat([]float64{1.5}, 15))
		}
		v = append(v, hits)
	}
	b, _ := json.Marshal(v)
	registerCorrections(t, `[{"character": "RaidenShogun", "tables": {"attack": `+string(b)+`}}]`)
	for _, l := range tab.Leaves() {
		for _, x := range l {
			if x != 1.5 {
				t.Fatalf("attack not written in place: %v", tab.Leaves())
			}
		}
	}
	osim.Reset()
	if tab.Leaves()[0][0] == 1.5 {
		t.Error("attack not restored by Reset")
	}
}

func TestTravelerTablesAreShared(t *testing.T) {
	defer osim.Reset()
	a := tables.Lookup(keys.AetherAnemo, "burstDot")
	l := tables.Lookup(keys.LumineAnemo, "burstDot")
	if a == nil || a != l {
		t.Fatalf("traveler tables: %p %p", a, l)
	}
	b, _ := json.Marshal(scaled(a.Builtin(), 3)[0])
	registerCorrections(t, `[{"character": "TravelerAnemo", "tables": {"burstDot": `+string(b)+`}}]`)
	if got, want := l.Leaves()[0][8], a.Builtin()[0][8]*3; got != want {
		t.Errorf("lumine burstDot lvl 9 = %v, want %v", got, want)
	}
	inf := osim.GetInfo()
	if !slices.Equal(inf.Corrected, []string{"aetheranemo", "lumineanemo"}) {
		t.Errorf("corrected %v", inf.Corrected)
	}
}

// ---------- base stats, ascension stat, energy ----------

func charCfg(lvl string, extra string) string {
	return `
raiden char lvl=` + lvl + ` cons=0 talent=9,9,9` + extra + `;
raiden add weapon="beginnersprotector" refine=1 lvl=90/90;
target lvl=100 resist=0.1 pos=0,2.4 radius=1;
options iteration=1 duration=20 swap_delay=12;
active raiden;
raiden attack;
`
}

func TestBaseFactor(t *testing.T) {
	defer osim.Reset()
	for _, lvl := range []string{"90/90", "80/90", "60/70"} {
		osim.Reset()
		cfg := charCfg(lvl, "")
		before := charByKey(t, newCore(t, cfg), keys.RaidenShogun)
		own, err := character.AvatarBaseStat(before.Base, catalog.CharacterMap[keys.RaidenShogun])
		if err != nil {
			t.Fatal(err)
		}
		registerCorrections(t, `[{"character": "raidenshogun", "baseFactor": {"hp": 0.9, "atk": 1.1}}]`)
		after := charByKey(t, newCore(t, cfg), keys.RaidenShogun)
		check := func(s attributes.Stat, f float64) {
			want := before.BaseStats[s] + own[s]*(f-1)
			if got := after.BaseStats[s]; math.Abs(got-want) > 1e-9 {
				t.Errorf("%v %v: %v, want %v (before %v, character's own %v)", lvl, s, got, want, before.BaseStats[s], own[s])
			}
		}
		check(attributes.BaseATK, 1.1)
		check(attributes.BaseHP, 0.9)
		check(attributes.BaseDEF, 1)
		if lvl == "90/90" && math.Abs(own[attributes.BaseATK]-337.24) > 0.01 {
			t.Errorf("Raiden's own base ATK at 90/90 = %v", own[attributes.BaseATK])
		}
	}
}

func TestAscensionStatReplaced(t *testing.T) {
	defer osim.Reset()
	// Raiden: ER 32% at A6. Replace it with CRIT Rate 20%.
	for _, tc := range []struct {
		lvl  string
		frac float64
	}{{"90/90", 1}, {"80/90", 1}, {"70/80", 0.75}, {"60/70", 0.5}, {"40/50", 0.25}, {"20/40", 0}} {
		osim.Reset()
		cfg := charCfg(tc.lvl, "")
		before := charByKey(t, newCore(t, cfg), keys.RaidenShogun)
		registerCorrections(t, `[{"character": "raiden", "ascensionStat": {"stat": "critRate_", "value": 20}}]`)
		after := charByKey(t, newCore(t, cfg), keys.RaidenShogun)
		dER := after.BaseStats[attributes.ER] - before.BaseStats[attributes.ER]
		dCR := after.BaseStats[attributes.CR] - before.BaseStats[attributes.CR]
		if math.Abs(dER+0.32*tc.frac) > 1e-9 || math.Abs(dCR-0.2*tc.frac) > 1e-9 {
			t.Errorf("%v: ER %+v CR %+v, want %+v %+v", tc.lvl, dER, dCR, -0.32*tc.frac, 0.2*tc.frac)
		}
	}
	// the app's { key, value } spelling works too
	osim.Reset()
	registerCorrections(t, `[{"character": "raiden", "ascensionStat": {"key": "electro_dmg_", "value": 28.8}}]`)
	ch := charByKey(t, newCore(t, charCfg("90/90", "")), keys.RaidenShogun)
	if math.Abs(ch.BaseStats[attributes.ElectroP]-0.288) > 1e-9 || math.Abs(ch.BaseStats[attributes.ER]-1) > 1e-9 {
		t.Errorf("electro%% %v ER %v", ch.BaseStats[attributes.ElectroP], ch.BaseStats[attributes.ER])
	}
}

func TestEnergyCost(t *testing.T) {
	defer osim.Reset()
	cfg := charCfg("90/90", " +params=[start_energy=40]")
	ch := charByKey(t, newCore(t, cfg), keys.RaidenShogun)
	if ch.EnergyMax != 90 {
		t.Fatalf("built-in energy %v", ch.EnergyMax)
	}
	if ok, _ := ch.ActionReady(action.ActionBurst, nil); ok {
		t.Error("burst ready with 40/90 energy")
	}
	registerCorrections(t, `[{"character": "raiden", "energyCost": 40}]`)
	ch = charByKey(t, newCore(t, cfg), keys.RaidenShogun)
	if ch.EnergyMax != 40 || ch.Energy != 40 {
		t.Errorf("energy %v / %v, want 40 / 40", ch.Energy, ch.EnergyMax)
	}
	if ok, _ := ch.ActionReady(action.ActionBurst, nil); !ok {
		t.Error("burst not ready with 40/40 energy")
	}

	// in a run: from 0 energy the burst comes earlier
	run := `
raiden char lvl=90/90 cons=0 talent=9,9,9 +params=[start_energy=0];
raiden add weapon="beginnersprotector" refine=1 lvl=90/90;
raiden add stats er=1;
target lvl=100 resist=0.1 pos=0,2.4 radius=1;
options iteration=1 duration=60 swap_delay=12;
active raiden;
raiden skill;
while 1 { if .raiden.burst.ready { raiden burst; } else { raiden attack; } }
`
	firstBurst := func() int {
		res, err := runSeed(run, 9)
		if err != nil {
			t.Fatal(err)
		}
		for _, a := range res.Characters[0].ActionEvents {
			if a.Action == "burst" {
				return a.Frame
			}
		}
		return math.MaxInt
	}
	cheap := firstBurst()
	osim.Reset()
	builtin := firstBurst()
	if cheap >= builtin {
		t.Errorf("first burst at frame %v with cost 40, %v with the built-in cost", cheap, builtin)
	}
}

// ---------- validation ----------

func TestInvalidCorrections(t *testing.T) {
	defer osim.Reset()
	registerCorrections(t, `[{"character": "raiden", "energyCost": 40}]`)
	flat := `[` + strings.TrimSuffix(strings.Repeat("0.5,", 15), ",") + `]`
	err := osim.RegisterJSON([]byte(`{"corrections": [
		{"character": "nobody"},
		{"character": "vesna", "tables": {"nope": [1]}},
		{"character": "Vesna", "tables": {"attack": ` + flat + `}},
		{"character": "RaidenShogun", "tables": {"charge": [1, 2, 3]}},
		{"character": "bennett", "tables": {"burstatk": [` + strings.Replace(flat, "0.5", "-1", 1) + `]}},
		{"character": "xiangling", "ascensionStat": {"stat": "atk%", "value": 10}},
		{"character": "xingqiu", "disabledCons": [0, 7, 2.5]},
		{"character": "keqing", "energyCost": 40},
		{"character": "keqing", "energyCost": -1},
		{"character": "osimcustom1", "energyCost": 40},
		{"character": "fischl", "baseFactor": {"atk": 0}}
	]}`))
	var ce *osim.ContentError
	if !errors.As(err, &ce) {
		t.Fatalf("expected a ContentError, got %v", err)
	}
	want := []string{
		`unknown character "nobody"`,
		`unknown table "nope"`,
		`table "attack": expected 6 entries, got 15 (shape [6 2 15])`,
		`table "charge": expected 15 entries, got 3 (shape [15])`,
		`table "burstatk": expected 15 entries, got 1 (shape [15])`,
		`ascensionStat: unknown stat key "atk%"`,
		`constellation must be 1-6, got 0; disabledCons: constellation must be 1-6, got 7; disabledCons: constellation must be 1-6, got 2.5`,
		``, // keqing: valid
		`keqing is already corrected by "keqing"; energyCost must be a finite number >= 0, got -1`,
		`custom character slot`,
		`baseFactor.atk must be a finite number > 0, got 0`,
	}
	got := map[string]bool{}
	for _, it := range ce.Items {
		if it.Kind != "correction" {
			t.Errorf("item kind %q: %+v", it.Kind, it)
		}
		got[it.ID+": "+it.Message] = true
	}
	if len(ce.Items) != len(want)-1 {
		t.Errorf("%v items, want %v: %+v", len(ce.Items), len(want)-1, ce.Items)
	}
	for _, w := range want {
		if w == "" {
			continue
		}
		found := false
		for g := range got {
			if strings.Contains(g, w) {
				found = true
			}
		}
		if !found {
			t.Errorf("no item contains %q; items: %+v", w, ce.Items)
		}
	}
	// a negative table value
	err = osim.RegisterJSON([]byte(`{"corrections": [{"character": "vesna", "tables": {"pinion": ` + strings.Replace(flat, "0.5", "-0.5", 1) + `}}]}`))
	if err == nil || !strings.Contains(err.Error(), "finite number >= 0") {
		t.Errorf("negative value: %v", err)
	}
	// nothing changed: the earlier correction is still registered
	if inf := osim.GetInfo(); !slices.Equal(inf.Corrected, []string{"raidenshogun"}) {
		t.Errorf("corrected after invalid documents: %v", inf.Corrected)
	}
}

func TestInfoCorrections(t *testing.T) {
	defer osim.Reset()
	inf := osim.GetInfo()
	if !inf.Corrections || inf.Version != osim.Version {
		t.Errorf("info: corrections %v version %v", inf.Corrections, inf.Version)
	}
	for _, k := range []string{"raidenshogun", "vesna", "vodyanitsa", "aetheranemo", "lumineanemo", "bennett"} {
		if !slices.Contains(inf.Correctable, k) {
			t.Errorf("%v not correctable", k)
		}
	}
	for _, k := range inf.Correctable {
		if strings.HasPrefix(k, "osimcustom") {
			t.Errorf("%v listed as correctable", k)
		}
	}
	// every correctable character has registered talent tables
	for _, k := range inf.Correctable {
		key, err := keys.CharString(k)
		if err != nil {
			t.Fatal(err)
		}
		if len(tables.Names(key)) == 0 {
			t.Errorf("%v has no talent tables", k)
		}
	}
	if len(inf.Corrected) != 0 {
		t.Errorf("corrected without content: %v", inf.Corrected)
	}
}
