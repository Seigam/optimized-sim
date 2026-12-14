package enlightenment_test

import (
	"errors"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/bennett"
	_ "github.com/genshinsim/gcsim/internal/characters/keqing"
	_ "github.com/genshinsim/gcsim/internal/characters/pingmo"
	_ "github.com/genshinsim/gcsim/internal/characters/xiangling"
	_ "github.com/genshinsim/gcsim/internal/characters/xiao"
	_ "github.com/genshinsim/gcsim/internal/characters/yelan"
	_ "github.com/genshinsim/gcsim/internal/characters/zhongli"
	"github.com/genshinsim/gcsim/internal/template/enlightenment"
	_ "github.com/genshinsim/gcsim/internal/weapons/sword/dullblade"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

type member struct {
	key  keys.Char
	beta bool // Keqing's beta kit
}

func newCore(t *testing.T, team ...member) *core.Core {
	t.Helper()
	c, err := core.New(core.Opt{Seed: 1, Debug: true, Delays: info.Delays{Swap: 1}})
	if err != nil {
		t.Fatal(err)
	}
	c.Combat.SetPlayer(avatar.New(c, info.Point{X: 0, Y: 0}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{X: 0, Y: 0, R: 1}})
	c.Combat.AddEnemy(e)
	for _, m := range team {
		p := testhelper.DefaultProfile(m.key, keys.DullBlade)
		if m.beta {
			p.Params["beta"] = 1
		}
		if _, err := c.AddChar(p); err != nil {
			t.Fatal(err)
		}
	}
	c.Player.SetActive(0)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	c.Combat.DefaultTarget = e.Key()
	return c
}

func advance(c *core.Core, frames int) {
	for range frames {
		c.F++
		c.Tick()
	}
}

func do(t *testing.T, c *core.Core, a action.Action, k keys.Char) {
	t.Helper()
	for {
		err := c.Player.ReadyCheck(a, k, nil)
		if err == nil {
			break
		}
		if !errors.Is(err, player.ErrActionNotReady) && !errors.Is(err, player.ErrPlayerNotReady) {
			t.Fatalf("%v %v: %v", k, a, err)
		}
		advance(c, 1)
		if c.F > 20000 {
			t.Fatalf("%v %v never ready", k, a)
		}
	}
	if err := c.Player.Exec(a, k, nil); err != nil {
		t.Fatal(err)
	}
	for !c.Player.CanQueueNextAction() {
		advance(c, 1)
	}
}

func m(k keys.Char) member { return member{key: k} }

func TestAspectTable(t *testing.T) {
	yang, yin, both := enlightenment.RadiantYang, enlightenment.ProfoundYin, enlightenment.RadiantYang|enlightenment.ProfoundYin
	want := map[keys.Char]enlightenment.Aspect{
		keys.Chongyun: yang, keys.Xiao: yang, keys.Ganyu: yang, keys.Yanfei: yang, keys.Keqing: yang, keys.HuTao: yang,
		keys.Yelan: yin, keys.Shenhe: yin, keys.Xianyun: yin,
		keys.Zhongli: both, keys.Pingmo: both,
	}
	got := enlightenment.Enlightened()
	if len(got) != len(want) {
		t.Errorf("%v Enlightened characters, want %v", len(got), len(want))
	}
	for k, a := range want {
		if got[k] != a || enlightenment.AspectOf(k) != a || !enlightenment.IsEnlightened(k) {
			t.Errorf("%v: aspect %v, want %v", k, got[k], a)
		}
	}
	for _, k := range []keys.Char{keys.Xiangling, keys.Bennett, keys.Xingqiu} {
		if enlightenment.IsEnlightened(k) {
			t.Errorf("%v is Enlightened", k)
		}
	}
	// the copy is a copy
	got[keys.Bennett] = yang
	if enlightenment.IsEnlightened(keys.Bennett) {
		t.Error("Enlightened() returned the table itself")
	}
}

func TestAccord(t *testing.T) {
	for _, tc := range []struct {
		name    string
		team    []member
		accord  bool
		members int
	}{
		{"keqing beta + pingmo", []member{{keys.Keqing, true}, m(keys.Pingmo), m(keys.Bennett)}, true, 2},
		{"keqing beta alone", []member{{keys.Keqing, true}, m(keys.Bennett), m(keys.Xiangling)}, false, 1},
		{"keqing beta + yelan", []member{{keys.Keqing, true}, m(keys.Yelan)}, true, 2},
		{"keqing live + yelan", []member{m(keys.Keqing), m(keys.Yelan)}, true, 2},
		{"keqing + xiao (two yang)", []member{m(keys.Keqing), m(keys.Xiao), m(keys.Bennett)}, false, 2},
		{"zhongli alone (both)", []member{m(keys.Zhongli), m(keys.Bennett)}, true, 1},
		{"no Enlightened member", []member{m(keys.Xiangling), m(keys.Bennett)}, false, 0},
	} {
		c := newCore(t, tc.team...)
		if enlightenment.PartyHasAccord(c) != tc.accord || len(enlightenment.Members(c)) != tc.members {
			t.Errorf("%v: accord %v (want %v), members %v (want %v)", tc.name, enlightenment.PartyHasAccord(c), tc.accord,
				len(enlightenment.Members(c)), tc.members)
		}
		for _, ch := range c.Player.Chars() {
			if want := tc.accord && enlightenment.IsEnlightened(ch.Base.Key); enlightenment.HasAccord(c, ch) != want {
				t.Errorf("%v: %v HasAccord %v", tc.name, ch.Base.Key, !want)
			}
		}
		lvl := 0
		if tc.accord {
			lvl = 1
		}
		if got := enlightenment.ContractLevel(c); got != lvl {
			t.Errorf("%v: contract level %v, want %v", tc.name, got, lvl)
		}
	}
}

// A Radiant Yang and a Profound Yin skill/burst within 30 s of each other (two different
// characters): Keqing (live kit; Init called by the test, as a reader of Grand Accord would) and
// Yelan.
func TestGrandAccordPairWindow(t *testing.T) {
	if enlightenment.PairWindow != 30*60 {
		t.Fatalf("pair window %v", enlightenment.PairWindow)
	}
	team := []member{m(keys.Keqing), m(keys.Yelan), m(keys.Xiangling)}

	c := newCore(t, team...)
	enlightenment.Init(c)
	do(t, c, action.ActionSkill, keys.Keqing)
	if enlightenment.GrandAccordActive(c) {
		t.Fatal("Grand Accord from a Radiant Yang skill alone")
	}
	advance(c, enlightenment.PairWindow-120)
	do(t, c, action.ActionSwap, keys.Yelan)
	do(t, c, action.ActionSkill, keys.Yelan)
	if !enlightenment.GrandAccordActive(c) || enlightenment.ContractLevel(c) != 2 {
		t.Fatal("expected Grand Accord from Radiant Yang + Profound Yin within 30 s")
	}
	if d := c.Status.Duration(enlightenment.GrandAccordKey); d > enlightenment.GrandAccordDuration || d < enlightenment.GrandAccordDuration-60 {
		t.Fatalf("Grand Accord duration %v", d)
	}

	// outside the window nothing happens; a non-Enlightened member's skill never counts
	c = newCore(t, team...)
	enlightenment.Init(c)
	do(t, c, action.ActionSkill, keys.Keqing)
	advance(c, enlightenment.PairWindow+1)
	do(t, c, action.ActionSwap, keys.Xiangling)
	do(t, c, action.ActionSkill, keys.Xiangling)
	do(t, c, action.ActionSwap, keys.Yelan)
	do(t, c, action.ActionSkill, keys.Yelan)
	if enlightenment.GrandAccordActive(c) {
		t.Fatal("Grand Accord although the casts were more than 30 s apart")
	}

	// without Init (nobody reads Grand Accord: live kits only) nothing is tracked
	c = newCore(t, team...)
	do(t, c, action.ActionSkill, keys.Keqing)
	do(t, c, action.ActionSwap, keys.Yelan)
	do(t, c, action.ActionSkill, keys.Yelan)
	if enlightenment.GrandAccordActive(c) {
		t.Fatal("Grand Accord tracked without Init")
	}

	// Keqing's beta kit calls Init itself
	c = newCore(t, member{keys.Keqing, true}, m(keys.Yelan))
	do(t, c, action.ActionSkill, keys.Keqing)
	do(t, c, action.ActionSwap, keys.Yelan)
	do(t, c, action.ActionSkill, keys.Yelan)
	if !enlightenment.GrandAccordActive(c) {
		t.Fatal("no Grand Accord with Keqing's beta kit + Yelan")
	}
}
