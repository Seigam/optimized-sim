package osimgeneric_test

import (
	"math"
	"strings"
	"testing"

	"github.com/genshinsim/gcsim/internal/characters/osimgeneric"
	"github.com/genshinsim/gcsim/pkg/catalog"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/shortcut"

	// registers every character, so templates can be probed
	_ "github.com/genshinsim/gcsim/pkg/simulation"
)

func hit(name string, ele attributes.Element, v float64) osimgeneric.Hit {
	vals := make([]float64, 15)
	for i := range vals {
		vals[i] = v
	}
	return osimgeneric.Hit{
		Name: name, Element: ele, Durability: 25, HitFrame: -1, Count: 1,
		Scaling: []osimgeneric.Scaling{{Stat: osimgeneric.ScaleATK, Values: vals}},
		ICDTag:  attacks.ICDTagNormalAttack,
	}
}

func def(template keys.Char) *osimgeneric.Definition {
	d := osimgeneric.Placeholder()
	d.ID = "test"
	d.Name = "Test"
	d.Element = attributes.Pyro
	d.Weapon = info.WeaponClassSpear
	d.Template = template
	d.Normal = [][]osimgeneric.Hit{
		{hit("N1", attributes.Physical, 0.5)},
		{hit("N2", attributes.Physical, 0.5)},
		{hit("N3a", attributes.Physical, 0.3), hit("N3b", attributes.Physical, 0.3)},
	}
	return d
}

func checkInvariants(t *testing.T, name string, v osimgeneric.FrameView) {
	t.Helper()
	if v.Anim < 1 || v.CanQueue < 1 {
		t.Errorf("%v: anim %v canQueue %v must be >= 1", name, v.Anim, v.CanQueue)
	}
	for a := action.Action(1); a < action.EndActionType; a++ {
		if v.Next[a] > v.Anim {
			t.Errorf("%v: next[%v]=%v > anim %v", name, a, v.Next[a], v.Anim)
		}
		if v.Next[a] < v.CanQueue {
			t.Errorf("%v: next[%v]=%v < canQueue %v", name, a, v.Next[a], v.CanQueue)
		}
	}
}

func TestReservedKeys(t *testing.T) {
	for i, k := range osimgeneric.Keys {
		name := k.String()
		if name != "osimcustom"+string(rune('1'+i)) {
			t.Errorf("key %v has name %q", i, name)
		}
		if shortcut.CharNameToKey[name] != k {
			t.Errorf("%v is not a config name", name)
		}
		if catalog.CharacterMap[k] == nil {
			t.Errorf("%v has no catalog data", name)
		}
		if _, ok := core.NewCharFuncMap[k]; !ok {
			t.Errorf("%v is not registered as a character", name)
		}
		if k >= keys.InvalidChar {
			t.Errorf("%v must be below InvalidChar", name)
		}
	}
}

func TestTemplateFramesXiangling(t *testing.T) {
	r, err := osimgeneric.Resolve(def(keys.Xiangling))
	if err != nil {
		t.Fatal(err)
	}
	if r.ProbeError() != "" {
		t.Fatalf("template probe failed: %v", r.ProbeError())
	}
	// xiangling N1: InitNormalCancelSlice(12, 20), CanQueueAfter = hitmark 12
	n1 := r.NormalView(0)
	if n1.Anim != 20 || n1.CanQueue != 12 || n1.Next[action.ActionSkill] != 12 {
		t.Errorf("N1 frames: anim %v canQueue %v skill %v, want 20/12/12", n1.Anim, n1.CanQueue, n1.Next[action.ActionSkill])
	}
	if len(n1.HitFrames) != 1 || n1.HitFrames[0] < 12 || n1.HitFrames[0] > 13 {
		t.Errorf("N1 hit frame %v, want ~12", n1.HitFrames)
	}
	// N3 of xiangling has two hits: 11 and 18
	n3 := r.NormalView(2)
	if len(n3.HitFrames) != 2 || n3.HitFrames[0] >= n3.HitFrames[1] {
		t.Errorf("N3 hit frames %v, want two increasing frames", n3.HitFrames)
	}
	// skill: InitAbilSlice(39), dash/jump 14
	sk := r.SkillView()
	if sk.Anim != 39 || sk.Next[action.ActionDash] != 14 {
		t.Errorf("skill frames: anim %v dash %v, want 39/14", sk.Anim, sk.Next[action.ActionDash])
	}
	// plunges are probed through the Xianyun airborne state: low plunge animation 77
	if lp := r.LowView(); lp.Anim != 77 {
		t.Errorf("low plunge anim %v, want 77", lp.Anim)
	}
	for i := range r.Steps() {
		checkInvariants(t, "normal", r.NormalView(i))
	}
	checkInvariants(t, "charge", r.ChargeView())
	checkInvariants(t, "skill", r.SkillView())
	checkInvariants(t, "burst", r.BurstView())
}

func TestUserFramesScaleTemplate(t *testing.T) {
	d := def(keys.Xiangling)
	d.Frames.Skill = 78
	d.Skill = []osimgeneric.Hit{hit("E", attributes.Pyro, 1)}
	d.Skill[0].HitFrame = 30
	r, err := osimgeneric.Resolve(d)
	if err != nil {
		t.Fatal(err)
	}
	sk := r.SkillView()
	if sk.Anim != 78 || sk.Next[action.ActionDash] != 28 {
		t.Errorf("scaled skill: anim %v dash %v, want 78/28", sk.Anim, sk.Next[action.ActionDash])
	}
	if sk.HitFrames[0] != 30 {
		t.Errorf("explicit hit frame changed to %v", sk.HitFrames[0])
	}
	checkInvariants(t, "skill", sk)
}

func TestDefaultsWithoutTemplate(t *testing.T) {
	for _, w := range []info.WeaponClass{info.WeaponClassSword, info.WeaponClassClaymore, info.WeaponClassSpear, info.WeaponClassBow, info.WeaponClassCatalyst} {
		d := def(keys.NoChar)
		d.Weapon = w
		r, err := osimgeneric.Resolve(d)
		if err != nil {
			t.Fatal(err)
		}
		for i := range r.Steps() {
			checkInvariants(t, "normal", r.NormalView(i))
			for _, f := range r.NormalView(i).HitFrames {
				if f <= 0 {
					t.Errorf("weapon %v step %v: hit frame %v", w, i, f)
				}
			}
		}
		checkInvariants(t, "charge", r.ChargeView())
		checkInvariants(t, "plunge", r.LowView())
		checkInvariants(t, "skill", r.SkillView())
		checkInvariants(t, "burst", r.BurstView())
	}
}

func TestUnknownTemplateFallsBack(t *testing.T) {
	r, err := osimgeneric.Resolve(def(keys.InvalidChar))
	if err != nil {
		t.Fatal(err)
	}
	if r.ProbeError() == "" {
		t.Error("expected a probe error for a template without implementation")
	}
	checkInvariants(t, "skill", r.SkillView())
}

func TestAvatarStats(t *testing.T) {
	d := def(keys.Xiangling)
	d.BaseHP, d.BaseATK, d.BaseDEF = 12000, 300, 700
	d.AscStat, d.AscValue = attributes.CR, 0.192
	r, err := osimgeneric.Resolve(d)
	if err != nil {
		t.Fatal(err)
	}
	at90, err := character.AvatarBaseStat(info.CharacterBase{Level: 90, MaxLevel: 90}, r.Avatar())
	if err != nil {
		t.Fatal(err)
	}
	near := func(a, b float64) bool { return math.Abs(a-b) < 1e-6 }
	if !near(at90[attributes.BaseHP], 12000) || !near(at90[attributes.BaseATK], 300) || !near(at90[attributes.BaseDEF], 700) {
		t.Errorf("lvl 90 base stats %v/%v/%v", at90[attributes.BaseHP], at90[attributes.BaseATK], at90[attributes.BaseDEF])
	}
	if !near(at90[attributes.CR], 0.05+0.192) {
		t.Errorf("lvl 90 crit rate %v, want 0.242", at90[attributes.CR])
	}
	at1, _ := character.AvatarBaseStat(info.CharacterBase{Level: 1, MaxLevel: 20}, r.Avatar())
	if at1[attributes.BaseHP] >= at90[attributes.BaseHP]/5 || at1[attributes.CR] != 0.05 {
		t.Errorf("lvl 1 stats look wrong: hp %v cr %v", at1[attributes.BaseHP], at1[attributes.CR])
	}
	if r.Avatar().Element.String() != "Fire" {
		t.Errorf("element %v", r.Avatar().Element)
	}
}

func TestValidation(t *testing.T) {
	d := def(keys.NoChar)
	d.Normal = nil
	d.EnergyCost = 0
	d.Element = attributes.Physical
	d.Template = keys.OsimCustom2
	_, err := osimgeneric.Resolve(d)
	if err == nil {
		t.Fatal("expected errors")
	}
	for _, want := range []string{"normal attack", "energy cost", "element", "template"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error %q does not mention %q", err, want)
		}
	}
}

func TestStrictLookup(t *testing.T) {
	osimgeneric.Reset()
	defer func() { osimgeneric.Strict = false }()
	osimgeneric.Strict = false
	if _, err := osimgeneric.Lookup(2); err != nil {
		t.Errorf("non-strict lookup: %v", err)
	}
	osimgeneric.Strict = true
	if _, err := osimgeneric.Lookup(2); err == nil || !strings.Contains(err.Error(), "slot 2") {
		t.Errorf("strict lookup error: %v", err)
	}
	r, err := osimgeneric.Resolve(def(keys.NoChar))
	if err != nil {
		t.Fatal(err)
	}
	osimgeneric.Install(map[int]*osimgeneric.Resolved{2: r})
	defer osimgeneric.Reset()
	if _, err := osimgeneric.Lookup(2); err != nil {
		t.Errorf("registered lookup: %v", err)
	}
	if catalog.CharacterMap[keys.OsimCustom2].Element.String() != "Fire" {
		t.Error("catalog element not updated on install")
	}
	info := osimgeneric.Info()
	if !info[1].Registered || info[1].ID != "test" || info[0].Registered {
		t.Errorf("info %+v", info)
	}
}
