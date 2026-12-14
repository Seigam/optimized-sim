package osim

import (
	"encoding/json"
	"math"
	"slices"
	"strings"
	"testing"

	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
)

func TestCompileEffect(t *testing.T) {
	cases := []struct {
		key     string
		value   float64
		kind    effectKind
		stat    attributes.Stat
		want    float64
		tag     attacks.AttackTag
		element attributes.Element
	}{
		{"atk_", 25, effStat, attributes.ATKP, 0.25, 0, 0},
		{"atk", 100, effStat, attributes.ATK, 100, 0, 0},
		{"eleMas", 80, effStat, attributes.EM, 80, 0, 0},
		{"enerRech_", 10, effStat, attributes.ER, 0.1, 0, 0},
		{"critRate_", 12, effStat, attributes.CR, 0.12, 0, 0},
		{"critDMG_", 40, effStat, attributes.CD, 0.4, 0, 0},
		{"electro_dmg_", 15, effStat, attributes.ElectroP, 0.15, 0, 0},
		{"physical_dmg_", 25, effStat, attributes.PhyP, 0.25, 0, 0},
		{"dmg_", 20, effStat, attributes.DmgP, 0.2, 0, 0},
		{"hp_", 20, effStat, attributes.HPP, 0.2, 0, 0},
		{"heal_", 15, effStat, attributes.Heal, 0.15, 0, 0},
		{"burst_dmg_", 30, effAtkDmg, 0, 0.3, attacks.AttackTagElementalBurst, 0},
		{"normal_critRate_", 10, effAtkCR, 0, 0.1, attacks.AttackTagNormal, 0},
		{"charged_critDMG_", 50, effAtkCD, 0, 0.5, attacks.AttackTagExtra, 0},
		{"plunging_dmgInc", 1000, effFlatDmg, 0, 1000, attacks.AttackTagPlunge, 0},
		{"cryo_critDMG_", 40, effAtkCD, 0, 0.4, 0, attributes.Cryo},
		{"pyro_dmgInc", 500, effFlatDmg, 0, 500, 0, attributes.Pyro},
		{"dmgInc", 300, effFlatDmg, 0, 300, 0, 0},
		{"def_shred_", 30, effEnemyDef, 0, -0.3, 0, 0},
		{"enemyDefRed_", 30, effEnemyDef, 0, -0.3, 0, 0},
		{"res_shred_", 20, effEnemyRes, 0, -0.2, 0, 0},
		{"electro_res_shred_", 20, effEnemyRes, 0, -0.2, 0, 0},
		{"hydro_enemyRes_", -25, effEnemyRes, 0, -0.25, 0, 0},
		{"skillCDRed_", 15, effCDRed, 0, 0.15, 0, 0},
	}
	for _, c := range cases {
		fx, err := compileEffect(Effect{Stat: c.key, Value: c.value})
		if err != nil {
			t.Errorf("%v: %v", c.key, err)
			continue
		}
		if fx.kind != c.kind || math.Abs(fx.value-c.want) > 1e-12 {
			t.Errorf("%v: kind %v value %v, want %v %v", c.key, fx.kind, fx.value, c.kind, c.want)
		}
		if c.kind == effStat && fx.stat != c.stat {
			t.Errorf("%v: stat %v, want %v", c.key, fx.stat, c.stat)
		}
		if c.tag != 0 && (len(fx.tags) == 0 || fx.tags[0] != c.tag) {
			t.Errorf("%v: tags %v, want %v", c.key, fx.tags, c.tag)
		}
		if fx.element != c.element {
			t.Errorf("%v: element %v, want %v", c.key, fx.element, c.element)
		}
	}
	res, _ := compileEffect(Effect{Stat: "res_shred_", Value: 10})
	if len(res.elements) != 8 {
		t.Errorf("res_shred_ elements %v", res.elements)
	}
	cd, _ := compileEffect(Effect{Stat: "cdRed_", Value: 10})
	if len(cd.actions) != 2 || cd.actions[0] != action.ActionSkill {
		t.Errorf("cdRed_ actions %v", cd.actions)
	}
	for _, bad := range []string{"atk%", "electro%", "foo_", "normal_bar_", "electro_foo"} {
		if _, err := compileEffect(Effect{Stat: bad, Value: 1}); err == nil {
			t.Errorf("%v: expected error", bad)
		}
	}
	w, err := compileEffect(Effect{Stat: "atk_", Value: 1, Window: &Window{FromS: 1, ToS: 2.5}})
	if err != nil || w.from != 60 || w.to != 150 || w.inWindow(59) || !w.inWindow(60) || w.inWindow(150) {
		t.Errorf("window: %+v %v", w, err)
	}
	if _, err := compileEffect(Effect{Stat: "atk_", Value: 1, Window: &Window{FromS: 2, ToS: 1}}); err == nil {
		t.Error("bad window accepted")
	}
}

func TestStatKeysCompile(t *testing.T) {
	for _, k := range StatKeys() {
		if _, err := compileEffect(Effect{Stat: k, Value: 1}); err != nil {
			t.Errorf("listed key %v does not compile: %v", k, err)
		}
	}
}

func TestSelectorJSON(t *testing.T) {
	var s struct {
		A Selector `json:"a"`
		B Selector `json:"b"`
		C Selector `json:"c"`
	}
	err := json.Unmarshal([]byte(`{"a":"all","b":{"element":"electro"},"c":{"character":"RaidenShogun"}}`), &s)
	if err != nil {
		t.Fatal(err)
	}
	if s.A.Kind != "all" || s.B.Kind != "element" || s.B.Element != "electro" || s.C.Kind != "character" || s.C.Character != "RaidenShogun" {
		t.Errorf("%+v", s)
	}
	if err := json.Unmarshal([]byte(`{"a":{}}`), &s); err == nil {
		t.Error("empty selector object accepted")
	}
	if err := json.Unmarshal([]byte(`{"a":{"region":"liyue"}}`), &s); err != nil || s.A.Kind != "region" || s.A.Region != "liyue" {
		t.Errorf("region selector: %+v %v", s.A, err)
	}
	if b, _ := json.Marshal(s.A); string(b) != `{"region":"liyue"}` {
		t.Errorf("region selector JSON %s", b)
	}
	if err := json.Unmarshal([]byte(`{"a":{"region":"liyue","character":"keqing"}}`), &s); err == nil {
		t.Error("selector with two keys accepted")
	}
}

func TestRegions(t *testing.T) {
	for _, c := range []struct {
		zone   info.ZoneType
		region string
		want   bool
	}{
		{info.ZoneLiyue, "liyue", true},
		{info.ZoneNodKraiZibai, "liyue", true},
		{info.ZoneNodKraiZibai, "nodkrai", true},
		{info.ZoneNodKrai, "nodkrai", true},
		{info.ZoneNodKrai, "liyue", false},
		{info.ZoneMondstadt, "liyue", false},
		{info.ZoneSnezhnaya, "snezhnaya", true},
		{info.ZoneUnknown, "mondstadt", false},
	} {
		if got := zoneInRegion(c.zone, c.region); got != c.want {
			t.Errorf("zone %v in %v: %v", c.zone, c.region, got)
		}
	}
	for raw, want := range map[string]string{"Liyue": "liyue", "nodKrai": "nodkrai", "Nod-Krai": "nodkrai", " fontaine ": "fontaine"} {
		if got, err := parseRegion(raw); err != nil || got != want {
			t.Errorf("parseRegion(%q) = %q, %v", raw, got, err)
		}
	}
	if _, err := parseRegion("teyvat"); err == nil {
		t.Error("unknown region accepted")
	}
	// a custom character never counts, whatever its zone says
	ch := &character.CharWrapper{CharZone: info.ZoneLiyue}
	ch.Base.Key = keys.Keqing
	if !inRegion(ch, "liyue") {
		t.Error("keqing is not Liyue")
	}
	ch.Base.Key = keys.OsimCustom1
	if inRegion(ch, "liyue") {
		t.Error("a custom character counted as Liyue")
	}
}

func TestCompileTriggerExtensions(t *testing.T) {
	b := &Buff{
		ID: "x", Scope: "team", AppliesTo: Selector{Kind: "region", Region: "Liyue"},
		Effects: []Effect{{Stat: "dmg_", Value: 30}},
		Timing: Timing{
			Kind:      "triggered",
			Trigger:   &Trigger{Event: "Skill", AlsoOn: []string{"burst", "skill", "BURST"}, By: Selector{Kind: "character", Character: "self"}},
			DurationS: 7,
			RefreshOn: &Trigger{Event: "damage", By: Selector{Kind: "self"}, Move: Moves{"Skill"}},
		},
		Requires: &Requirement{Region: "liyue", AtLeast: 2},
		StackKey: " set.4.1 ",
	}
	cb, err := compileBuff(b, false, nil)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(cb.trigger.events, []string{"skill", "burst"}) || cb.trigger.tags != nil {
		t.Errorf("trigger %+v", cb.trigger)
	}
	if !slices.Equal(cb.refreshOn.events, []string{"damage"}) || !slices.Equal(cb.refreshOn.tags, []attacks.AttackTag{attacks.AttackTagElementalArt, attacks.AttackTagElementalArtHold}) {
		t.Errorf("refreshOn %+v", cb.refreshOn)
	}
	if cb.applies.kind != "region" || cb.applies.region != "liyue" || cb.requires == nil || *cb.requires != (requirement{"liyue", 2}) || cb.stackKey != "set.4.1" {
		t.Errorf("compiled %+v", cb)
	}
	if !cb.usesSelf() {
		t.Error("trigger by self not seen")
	}
	b.Timing.Trigger.By = Selector{Kind: "any"}
	cb, _ = compileBuff(b, false, nil)
	if !cb.usesSelf() {
		t.Error("refreshOn by self not seen")
	}
	b.Timing.RefreshOn.By = Selector{Kind: "region", Region: "liyue"}
	cb, _ = compileBuff(b, false, nil)
	if cb.usesSelf() || cb.refreshOn.by.kind != "region" {
		t.Errorf("usesSelf without self: %+v", cb.refreshOn.by)
	}
}

func TestResolveCharRef(t *testing.T) {
	for raw, want := range map[string]string{
		"RaidenShogun":    "raidenshogun",
		"raiden":          "raidenshogun",
		"KaedeharaKazuha": "kaedeharakazuha",
		"Tartaglia":       "tartaglia",
		"osimcustom3":     "osimcustom3",
	} {
		r, err := resolveCharRef(raw, nil)
		if err != nil || len(r.keys) != 1 || r.keys[0].String() != want {
			t.Errorf("%v: %+v %v", raw, r, err)
		}
	}
	r, err := resolveCharRef("TravelerElectro", nil)
	if err != nil || len(r.keys) == 0 {
		t.Errorf("traveler: %+v %v", r, err)
	}
	if _, err := resolveCharRef("NotAChar", nil); err == nil {
		t.Error("unknown character accepted")
	}
	r, _ = resolveCharRef("self", nil)
	if !r.self {
		t.Error("self not recognised")
	}
}

func TestCompileBuffErrors(t *testing.T) {
	b := &Buff{
		ID: "x", Scope: "enemy", AppliesTo: Selector{Kind: "all"},
		Effects: []Effect{{Stat: "atk_", Value: 10}, {Stat: "bogus", Value: 1}},
		Timing:  Timing{Kind: "triggered", Trigger: &Trigger{Event: "explode", By: Selector{Kind: "active"}}, DurationS: 0, MaxStacks: -1, Refresh: "sometimes"},
	}
	_, err := compileBuff(b, false, nil)
	if err == nil {
		t.Fatal("expected errors")
	}
	for _, want := range []string{"bogus", "scope enemy", "durationS", "maxStacks", "refresh", "trigger event", "cannot be active"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error does not mention %q: %v", want, err)
		}
	}
	ok := &Buff{
		ID: "y", Scope: "team", AppliesTo: Selector{Kind: "element", Element: "electro"},
		Effects: []Effect{{Stat: "atk_", Value: 10}},
		Timing:  Timing{Kind: "triggered", Trigger: &Trigger{Event: "reaction", By: Selector{Kind: "any"}, Reaction: "Electro-Charged"}, DurationS: 5, MaxStacks: 2},
	}
	cb, err := compileBuff(ok, false, nil)
	if err != nil {
		t.Fatal(err)
	}
	if cb.refresh != "reset" || len(cb.trigger.reactions) != 1 || cb.trigger.reactions[0] != event.OnElectroCharged || cb.dur != 300 {
		t.Errorf("compiled %+v %+v", cb, cb.trigger)
	}
}
