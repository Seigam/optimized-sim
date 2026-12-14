package osim_test

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
	"testing"

	"github.com/genshinsim/gcsim/internal/weapons/osimweapon"
	"github.com/genshinsim/gcsim/pkg/catalog"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/osim"
	"github.com/genshinsim/gcsim/pkg/simulation"
	"github.com/genshinsim/gcsim/pkg/simulator"
)

func registerWeapons(t *testing.T, weapons string) {
	t.Helper()
	if err := osim.RegisterJSON([]byte(`{"weapons": ` + weapons + `}`)); err != nil {
		t.Fatal(err)
	}
}

// dullBladeATK is Dull Blade's base ATK at a level, computed exactly as gcsim does.
func dullBladeATK(t *testing.T, lvl, maxLvl int) float64 {
	t.Helper()
	v, err := character.WeaponBaseStat(info.WeaponProfile{Level: lvl, MaxLevel: maxLvl}, catalog.WeaponMap[keys.DullBlade])
	if err != nil {
		t.Fatal(err)
	}
	return v[attributes.BaseATK]
}

func jsonNumber(v float64) string {
	b, _ := json.Marshal(v)
	return string(b)
}

// ---------- exactness: a beta weapon = a real weapon with the same stats ----------

// %BENNETT% / %KEQING% are the weapon lines; %KEQING_CR% an optional extra stats line placed
// after keqing's other add stats line, %BENNETT_ER% the same for bennett.
const betaTeamCfg = `
bennett char lvl=90/90 cons=1 talent=9,9,9;
%BENNETT%
bennett add set="noblesseoblige" count=4;
bennett add stats hp=4780 atk=311 er=0.518 pyro%=0.466 cr=0.311;
%BENNETT_ER%
keqing char lvl=90/90 cons=0 talent=9,9,9;
%KEQING%
keqing add set="thunderingfury" count=4;
keqing add stats hp=4780 atk=311 atk%=0.466 electro%=0.466 cr=0.311 cd=0.5;
%KEQING_CR%
fischl char lvl=90/90 cons=6 talent=9,9,9;
fischl add weapon="thestringless" refine=3 lvl=90/90;
fischl add stats hp=4780 atk=311 atk%=0.466 electro%=0.466 cr=0.311;
xingqiu char lvl=90/90 cons=6 talent=9,9,9;
xingqiu add weapon="sacrificialsword" refine=5 lvl=90/90;
xingqiu add stats hp=4780 atk=311 atk%=0.466 hydro%=0.466 cr=0.311;
target lvl=100 resist=0.1 pos=0,2.4 radius=1;
energy every interval=480,720 amount=1;
options iteration=1 duration=30 swap_delay=12;
active bennett;
while 1 {
  if .bennett.burst.ready { bennett burst; }
  if .bennett.skill.ready { bennett skill; }
  if .fischl.skill.ready { fischl skill; }
  if .xingqiu.burst.ready { xingqiu burst; }
  if .xingqiu.skill.ready { xingqiu skill; }
  if .keqing.burst.ready { keqing burst; }
  if .keqing.skill.ready { keqing skill, attack:2, charge; }
  keqing attack:4;
}
`

func betaTeam(bennett, keqing, bennettER, keqingCR string) string {
	r := strings.NewReplacer("%BENNETT%", bennett, "%KEQING%", keqing, "%BENNETT_ER%", bennettER, "%KEQING_CR%", keqingCR)
	return r.Replace(betaTeamCfg)
}

// iterationDamage is every damage event of one seeded iteration, in order.
func iterationDamage(t *testing.T, cfg string, seed int64) []float64 {
	t.Helper()
	res, err := runSeed(cfg, seed)
	if err != nil {
		t.Fatal(err)
	}
	var out []float64
	for _, c := range res.Characters {
		for _, d := range c.DamageEvents {
			out = append(out, d.Damage)
		}
	}
	return append(out, res.TotalDamage)
}

func sameIterations(t *testing.T, label, want, got string) {
	t.Helper()
	for seed := int64(1); seed <= 50; seed++ {
		a := iterationDamage(t, want, seed)
		b := iterationDamage(t, got, seed)
		if len(a) != len(b) {
			t.Fatalf("%v, seed %v: %v vs %v damage events", label, seed, len(a), len(b))
		}
		for i := range a {
			if math.Float64bits(a[i]) != math.Float64bits(b[i]) {
				t.Fatalf("%v, seed %v, event %v: %v vs %v (not bit-identical)", label, seed, i, a[i], b[i])
			}
		}
	}
}

func TestBetaWeaponBaseATKIsExact(t *testing.T) {
	defer osim.Reset()
	osim.Reset()
	// Bennett's burst scales with his base ATK (character + weapon): the most sensitive reader.
	bennett70 := dullBladeATK(t, 70, 70)
	keqing90 := dullBladeATK(t, 90, 90)
	if bennett70 <= 0 || keqing90 <= bennett70 {
		t.Fatalf("dull blade base ATK 70/70 %v, 90/90 %v", bennett70, keqing90)
	}
	real := betaTeam(
		`bennett add weapon="dullblade" refine=1 lvl=70/70;`,
		`keqing add weapon="dullblade" refine=1 lvl=90/90;`, "", "")
	beta := betaTeam(
		`bennett add weapon="osimweaponsword" refine=1 lvl=90/90;`,
		`keqing add weapon="osimweaponsword" refine=5 lvl=1/20;`, "", "") // lvl and refine are ignored
	registerWeapons(t, `[
		{"character": "Bennett", "id": "beta-blade", "name": "Beta Blade", "weaponType": "sword", "baseAtk": `+jsonNumber(bennett70)+`},
		{"character": "keqing", "weaponType": "sword", "baseAtk": `+jsonNumber(keqing90)+`, "substat": null}
	]`)
	sameIterations(t, "base ATK", real, beta)

	// the beta weapon really is in the base ATK: a different value changes the result
	registerWeapons(t, `[
		{"character": "Bennett", "weaponType": "sword", "baseAtk": `+jsonNumber(bennett70+1)+`},
		{"character": "keqing", "weaponType": "sword", "baseAtk": `+jsonNumber(keqing90)+`}
	]`)
	if a, b := iterationDamage(t, real, 3), iterationDamage(t, beta, 3); a[len(a)-1] == b[len(b)-1] {
		t.Error("base ATK +1 on Bennett did not change the damage")
	}
}

func TestBetaWeaponSubstatIsExact(t *testing.T) {
	defer osim.Reset()
	real := betaTeam(
		`bennett add weapon="dullblade" refine=1 lvl=90/90;`,
		`keqing add weapon="dullblade" refine=1 lvl=90/90;`,
		`bennett add stats er=0.3;`,
		`keqing add stats cr=0.25;`)
	beta := betaTeam(
		`bennett add weapon="osimweaponsword" refine=1 lvl=90/90;`,
		`keqing add weapon="osimweaponsword" refine=1 lvl=90/90;`, "", "")
	atk := jsonNumber(dullBladeATK(t, 90, 90))
	registerWeapons(t, `[
		{"character": "bennett", "weaponType": "sword", "baseAtk": `+atk+`, "substat": {"key": "enerRech_", "value": 30}},
		{"character": "Keqing", "weaponType": "sword", "baseAtk": `+atk+`, "substat": {"key": "critRate_", "value": 25}}
	]`)
	sameIterations(t, "substat", real, beta)

	// the substat is really applied: CRIT Rate 20 instead of 25 changes some iteration
	registerWeapons(t, `[
		{"character": "bennett", "weaponType": "sword", "baseAtk": `+atk+`, "substat": {"key": "enerRech_", "value": 30}},
		{"character": "Keqing", "weaponType": "sword", "baseAtk": `+atk+`, "substat": {"key": "critRate_", "value": 20}}
	]`)
	changed := false
	for seed := int64(1); seed <= 50 && !changed; seed++ {
		a, b := iterationDamage(t, real, seed), iterationDamage(t, beta, seed)
		changed = a[len(a)-1] != b[len(b)-1]
	}
	if !changed {
		t.Error("CRIT Rate substat 20 instead of 25 changed no iteration")
	}
}

// ---------- ATK% scales the beta base ATK; the config is untouched ----------

const soloBetaCfg = `
keqing char lvl=90/90 cons=0 talent=9,9,9;
keqing add weapon="%WEAPON%" refine=1 lvl=90/90;
keqing add stats atk=100 atk%=0.5;
target lvl=100 resist=0.1 pos=0,2.4 radius=1;
options iteration=1 duration=10 swap_delay=12;
active keqing;
keqing attack;
`

func soloBeta(weapon string) string { return strings.Replace(soloBetaCfg, "%WEAPON%", weapon, 1) }

func TestBetaWeaponScalesWithATKPercent(t *testing.T) {
	defer osim.Reset()
	registerWeapons(t, `[{"character": "keqing", "weaponType": "sword", "baseAtk": 600, "substat": {"key": "atk_", "value": 20}}]`)
	cfg := soloBeta("osimweaponsword")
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
	ch := c.Player.ByIndex(0)
	own, err := character.AvatarBaseStat(ch.Base, catalog.CharacterMap[keys.Keqing])
	if err != nil {
		t.Fatal(err)
	}
	wantBase := own[attributes.BaseATK] + 600
	if got := ch.BaseStats[attributes.BaseATK]; math.Abs(got-wantBase) > 1e-9 {
		t.Errorf("base ATK %v, want %v", got, wantBase)
	}
	// atk% 0.5 from the config + 0.2 from the substat (Keqing ascends in CRIT DMG)
	want := wantBase*(1+0.5+0.2) + 100
	if got := ch.TotalAtk(); math.Abs(got-want) > 1e-9 {
		t.Errorf("total ATK %v, want %v", got, want)
	}
	// the parsed config (character_details.stats) does not see the weapon
	st := simcfg.Characters[0].Stats
	if st[attributes.BaseATK] != 0 || st[attributes.ATKP] != 0.5 {
		t.Errorf("config stats changed: base atk %v, atk%% %v", st[attributes.BaseATK], st[attributes.ATKP])
	}
}

// ---------- errors at run time ----------

func TestBetaWeaponTypeMismatch(t *testing.T) {
	defer osim.Reset()
	registerWeapons(t, `[{"character": "keqing", "weaponType": "claymore", "baseAtk": 600}]`)
	_, err := runSeed(soloBeta("osimweaponsword"), 1)
	want := "keqing wields osimweaponsword but the beta weapon registered for keqing is a claymore (osimweaponclaymore)"
	if err == nil || !strings.Contains(err.Error(), want) {
		t.Errorf("expected %q, got %v", want, err)
	}
	if _, err := runSeed(soloBeta("osimweaponclaymore"), 1); err != nil {
		t.Errorf("matching key: %v", err)
	}
}

func TestUnregisteredBetaWeapon(t *testing.T) {
	defer osim.Reset()
	osim.Reset()
	// not strict (Go tests): a weapon without stats
	c := newCore(t, soloBeta("osimweaponbow"))
	ch := c.Player.ByIndex(0)
	own, err := character.AvatarBaseStat(ch.Base, catalog.CharacterMap[keys.Keqing])
	if err != nil {
		t.Fatal(err)
	}
	if got := ch.BaseStats[attributes.BaseATK]; got != own[attributes.BaseATK] {
		t.Errorf("unregistered beta weapon added base ATK: %v, character's own %v", got, own[attributes.BaseATK])
	}

	osimweapon.Strict = true
	defer func() { osimweapon.Strict = false }()
	_, err = runSeed(soloBeta("osimweaponsword"), 1)
	want := "osimweaponsword: no beta weapon registered for keqing (registerCustomContent weapons)"
	if err == nil || !strings.Contains(err.Error(), want) {
		t.Errorf("expected %q, got %v", want, err)
	}
	// a weapon registered for someone else does not help
	registerWeapons(t, `[{"character": "fischl", "weaponType": "sword", "baseAtk": 600}]`)
	if _, err := runSeed(soloBeta("osimweaponsword"), 1); err == nil || !strings.Contains(err.Error(), want) {
		t.Errorf("weapon of another character: expected %q, got %v", want, err)
	}
	// clearing the content makes it an error again
	registerWeapons(t, `[{"character": "keqing", "weaponType": "sword", "baseAtk": 600}]`)
	if _, err := runSeed(soloBeta("osimweaponsword"), 1); err != nil {
		t.Fatalf("registered: %v", err)
	}
	if err := osim.RegisterJSON([]byte(`{}`)); err != nil {
		t.Fatal(err)
	}
	if _, err := runSeed(soloBeta("osimweaponsword"), 1); err == nil || !strings.Contains(err.Error(), want) {
		t.Errorf("after {}: expected %q, got %v", want, err)
	}
}

// ---------- custom characters and travelers ----------

func TestCustomCharacterWieldsBetaWeapon(t *testing.T) {
	defer osim.Reset()
	var content osim.Content
	if err := json.Unmarshal([]byte(readFile(t, "testdata/content.json")), &content); err != nil {
		t.Fatal(err)
	}
	cfg := strings.Replace(readFile(t, "testdata/team.txt"),
		`osimcustom1 add weapon="mistsplitterreforged" refine=1 lvl=90/90;`,
		`osimcustom1 add weapon="osimweaponsword" refine=1 lvl=90/90;`, 1)
	for _, ref := range []string{"beta-hero", "osimcustom1"} {
		content.Weapons = []osim.Weapon{{Character: ref, ID: "beta-blade", WeaponType: "sword", BaseAtk: 674, Substat: &osim.StatPair{Key: "critDMG_", Value: 44.1}}}
		mustRegister(t, content)
		if got := osim.GetInfo().BetaWeapons; !slices.Equal(got, []string{"osimcustom1"}) {
			t.Errorf("%v: betaWeapons %v", ref, got)
		}
		c := newCore(t, cfg)
		ch := c.Player.ByIndex(0)
		own, err := character.AvatarBaseStat(ch.Base, catalog.CharacterMap[keys.OsimCustom1])
		if err != nil {
			t.Fatal(err)
		}
		if got, want := ch.BaseStats[attributes.BaseATK], own[attributes.BaseATK]+674; math.Abs(got-want) > 1e-9 {
			t.Errorf("%v: base ATK %v, want %v", ref, got, want)
		}
		// config cd=0.8, default 0.5, ascension critDMG_ 38.4, weapon 44.1
		if got, want := ch.BaseStats[attributes.CD], 0.8+0.5+0.384+0.441; math.Abs(got-want) > 1e-9 {
			t.Errorf("%v: crit dmg %v, want %v", ref, got, want)
		}
		if _, err := runSeed(cfg, 1); err != nil {
			t.Errorf("%v: run: %v", ref, err)
		}
	}
}

func TestTravelerBetaWeapon(t *testing.T) {
	defer osim.Reset()
	registerWeapons(t, `[{"character": "TravelerAnemo", "weaponType": "sword", "baseAtk": 500}]`)
	if got := osim.GetInfo().BetaWeapons; !slices.Equal(got, []string{"aetheranemo", "lumineanemo"}) {
		t.Errorf("betaWeapons %v", got)
	}
	err := osim.RegisterJSON([]byte(`{"weapons": [
		{"character": "TravelerAnemo", "weaponType": "sword", "baseAtk": 500},
		{"character": "lumineanemo", "weaponType": "sword", "baseAtk": 600}
	]}`))
	if err == nil || !strings.Contains(err.Error(), `lumineanemo already has a beta weapon (from "TravelerAnemo")`) {
		t.Errorf("traveler twice: %v", err)
	}
}

// ---------- validation ----------

func TestInvalidWeapons(t *testing.T) {
	defer osim.Reset()
	registerWeapons(t, `[{"character": "fischl", "weaponType": "bow", "baseAtk": 510}]`)
	err := osim.RegisterJSON([]byte(`{"weapons": [
		{"character": "", "weaponType": "sword", "baseAtk": 500},
		{"character": "nobody", "weaponType": "sword", "baseAtk": 500},
		{"character": "self", "weaponType": "sword", "baseAtk": 500},
		{"character": "keqing", "weaponType": "sword", "baseAtk": 500},
		{"character": "Keqing", "id": "second", "weaponType": "sword", "baseAtk": 500},
		{"character": "xingqiu", "weaponType": "dagger", "baseAtk": 500},
		{"character": "bennett", "weaponType": "sword", "baseAtk": 0},
		{"character": "fischl", "weaponType": "bow", "baseAtk": -5},
		{"character": "xiangling", "weaponType": "polearm", "baseAtk": 10001},
		{"character": "raiden", "weaponType": "polearm", "baseAtk": 600, "substat": {"key": "atk%", "value": 10}},
		{"character": "nahida", "weaponType": "catalyst", "baseAtk": 600, "substat": {"key": "eleMas", "value": -1}},
		{"character": "yelan", "weaponType": "bow", "baseAtk": 600, "substat": {"key": "critRate_", "value": 1000.5}},
		{"character": "zhongli", "weaponType": "polearm", "baseAtk": 600, "substat": {"key": "hp", "value": 100001}},
		{"character": "kazuha", "weaponType": "sword", "baseAtk": 600, "substat": {"key": "", "value": 10}}
	]}`))
	var ce *osim.ContentError
	if !errors.As(err, &ce) {
		t.Fatalf("expected a ContentError, got %v", err)
	}
	want := []string{
		`: missing character`,
		`nobody: unknown character "nobody"`,
		`self: "self" is not a character here`,
		`second: keqing already has a beta weapon (from "keqing")`,
		`xingqiu: unknown weaponType "dagger"`,
		`bennett: baseAtk must be a finite number > 0 and <= 10000, got 0`,
		`fischl: baseAtk must be a finite number > 0 and <= 10000, got -5`,
		`xiangling: baseAtk must be a finite number > 0 and <= 10000, got 10001`,
		`raiden: substat: unknown stat key "atk%"`,
		`nahida: substat: value must be a finite number >= 0 and <= 100000, got -1`,
		`yelan: substat: value must be a finite number >= 0 and <= 1000, got 1000.5`,
		`zhongli: substat: value must be a finite number >= 0 and <= 100000, got 100001`,
		`kazuha: substat: unknown stat key ""`,
	}
	if len(ce.Items) != len(want) {
		t.Errorf("%v items, want %v: %+v", len(ce.Items), len(want), ce.Items)
	}
	for _, w := range want {
		found := false
		for _, it := range ce.Items {
			if it.Kind != "weapon" {
				t.Errorf("item kind %q: %+v", it.Kind, it)
			}
			if strings.Contains(it.ID+": "+it.Message, w) {
				found = true
			}
		}
		if !found {
			t.Errorf("no item contains %q; items: %+v", w, ce.Items)
		}
	}
	if !strings.Contains(osim.ErrorJSON(err), `"kind":"weapon"`) {
		t.Errorf("error JSON: %v", osim.ErrorJSON(err))
	}
	// nothing changed: the earlier weapon is still registered
	if got := osim.GetInfo().BetaWeapons; !slices.Equal(got, []string{"fischl"}) {
		t.Errorf("betaWeapons after an invalid document: %v", got)
	}
	// a valid weapon next to an invalid item of another kind is not registered either
	err = osim.RegisterJSON([]byte(`{"weapons": [{"character": "keqing", "weaponType": "sword", "baseAtk": 500}],
		"corrections": [{"character": "nobody"}]}`))
	if err == nil {
		t.Fatal("invalid correction accepted")
	}
	if got := osim.GetInfo().BetaWeapons; !slices.Equal(got, []string{"fischl"}) {
		t.Errorf("betaWeapons after an invalid correction: %v", got)
	}
}

func TestValidSubstatKeys(t *testing.T) {
	defer osim.Reset()
	statKeys := []string{"hp", "hp_", "atk", "atk_", "def", "def_", "eleMas", "enerRech_", "critRate_", "critDMG_", "heal_", "physical_dmg_"}
	for _, e := range []string{"pyro", "hydro", "dendro", "electro", "cryo", "anemo", "geo"} {
		statKeys = append(statKeys, e+"_dmg_")
	}
	for _, k := range statKeys {
		registerWeapons(t, fmt.Sprintf(`[{"character": "keqing", "weaponType": "sword", "baseAtk": 500, "substat": {"key": %q, "value": 10}}]`, k))
	}
}

func TestInfoWeapons(t *testing.T) {
	defer osim.Reset()
	osim.Reset()
	inf := osim.GetInfo()
	if !inf.Weapons || inf.Version != osim.Version {
		t.Errorf("weapons %v version %v", inf.Weapons, inf.Version)
	}
	if want := []string{"osimweaponsword", "osimweaponclaymore", "osimweaponpolearm", "osimweaponbow", "osimweaponcatalyst"}; !slices.Equal(inf.WeaponKeys, want) {
		t.Errorf("weaponKeys %v", inf.WeaponKeys)
	}
	if inf.BetaWeapons == nil || len(inf.BetaWeapons) != 0 {
		t.Errorf("betaWeapons without content: %#v", inf.BetaWeapons)
	}
	registerWeapons(t, `[{"character": "xingqiu", "weaponType": "sword", "baseAtk": 500}, {"character": "bennett", "weaponType": "sword", "baseAtk": 500}]`)
	if got := osim.GetInfo().BetaWeapons; !slices.Equal(got, []string{"bennett", "xingqiu"}) {
		t.Errorf("betaWeapons %v", got)
	}
	b, _ := json.Marshal(osim.GetInfo())
	for _, f := range []string{`"weapons":true`, `"weaponKeys":["osimweaponsword",`, `"betaWeapons":["bennett","xingqiu"]`, `"corrections":true`} {
		if !strings.Contains(string(b), f) {
			t.Errorf("osimInfo JSON has no %v: %s", f, b)
		}
	}
	if err := osim.RegisterJSON([]byte(``)); err != nil {
		t.Fatal(err)
	}
	if got := osim.GetInfo().BetaWeapons; len(got) != 0 {
		t.Errorf("betaWeapons after \"\": %v", got)
	}
}
