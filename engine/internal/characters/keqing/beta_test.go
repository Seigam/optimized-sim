package keqing

// Tests of the GI 7.4 beta kit (beta.go): live kit unchanged, each beta piece, Enlightenment.

import (
	"errors"
	"math"
	"strings"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/bennett"
	_ "github.com/genshinsim/gcsim/internal/characters/pingmo"
	_ "github.com/genshinsim/gcsim/internal/characters/xiangling"
	_ "github.com/genshinsim/gcsim/internal/characters/xiao"
	_ "github.com/genshinsim/gcsim/internal/characters/yelan"
	"github.com/genshinsim/gcsim/internal/template/enlightenment"
	_ "github.com/genshinsim/gcsim/internal/weapons/sword/dullblade"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

const frameLimit = 20000

type kit struct {
	beta   bool
	cons   int
	seed   int64
	noCrit bool
	params map[string]int // extra profile params of Keqing
}

type testSim struct {
	t    *testing.T
	core *core.Core
	kq   *char
	trgs []*enemy.Enemy
	dmg  []dmgEvent
}

type dmgEvent struct {
	target int
	f      int
	atk    info.AttackEvent
	dmg    float64
}

// newTestSim: Keqing first (active, talents 10/10/10) plus the team, two enemies at the player's
// spot (resistance 0), every damage event recorded.
func newTestSim(t *testing.T, k kit, team ...keys.Char) *testSim {
	t.Helper()
	s, err := buildSim(k, team...)
	if err != nil {
		t.Fatal(err)
	}
	s.t = t
	return s
}

func buildSim(k kit, team ...keys.Char) (*testSim, error) {
	seed := k.seed
	if seed == 0 {
		seed = 1
	}
	c, err := core.New(core.Opt{Seed: seed, Debug: true, Delays: info.Delays{Swap: 1}})
	if err != nil {
		return nil, err
	}
	c.Combat.SetPlayer(avatar.New(c, info.Point{X: 0, Y: 0}, 1))
	var trgs []*enemy.Enemy
	for range 2 {
		e := enemy.New(c, info.EnemyProfile{
			Level:  100,
			Resist: make(map[attributes.Element]float64),
			Pos:    info.Coord{X: 0, Y: 0, R: 1},
		})
		trgs = append(trgs, e)
		c.Combat.AddEnemy(e)
	}
	for i, key := range append([]keys.Char{keys.Keqing}, team...) {
		p := testhelper.DefaultProfile(key, keys.DullBlade)
		p.Talents = info.TalentProfile{Attack: 10, Skill: 10, Burst: 10}
		if i == 0 {
			p.Base.Cons = k.cons
			if k.beta {
				p.Params["beta"] = 1
			}
			for pk, pv := range k.params {
				p.Params[pk] = pv
			}
			if k.noCrit {
				p.Stats[attributes.CR] = -1
			}
		}
		if _, err := c.AddChar(p); err != nil {
			return nil, err
		}
	}
	c.Player.SetActive(0)
	if err := c.Init(); err != nil {
		return nil, err
	}
	c.Combat.DefaultTarget = trgs[0].Key()
	s := &testSim{core: c, kq: c.Player.ByIndex(0).Character.(*char), trgs: trgs}
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		e := args[0].(*enemy.Enemy)
		atk := args[1].(*info.AttackEvent)
		ti := 0
		if e.Key() == trgs[1].Key() {
			ti = 1
		}
		s.dmg = append(s.dmg, dmgEvent{target: ti, f: c.F, atk: *atk, dmg: args[2].(float64)})
	}, "test-record")
	s.advance()
	return s, nil
}

func (s *testSim) advance() {
	s.core.F++
	s.core.Tick()
}

func (s *testSim) wait(frames int) {
	for range frames {
		s.advance()
	}
}

// do waits until the action can be used, uses it and waits until the next action can be queued.
func (s *testSim) do(a action.Action, k keys.Char) {
	s.t.Helper()
	p := map[string]int{}
	for {
		err := s.core.Player.ReadyCheck(a, k, p)
		if err == nil {
			break
		}
		if !errors.Is(err, player.ErrActionNotReady) && !errors.Is(err, player.ErrPlayerNotReady) {
			s.t.Fatalf("%v %v: unexpected ready error: %v", k, a, err)
		}
		s.advance()
		if s.core.F > frameLimit {
			s.t.Fatalf("%v %v never became ready", k, a)
		}
	}
	if err := s.core.Player.Exec(a, k, p); err != nil {
		s.t.Fatalf("%v %v: exec error: %v", k, a, err)
	}
	for !s.core.Player.CanQueueNextAction() {
		s.advance()
	}
}

func (s *testSim) burst() {
	s.t.Helper()
	s.core.Flags.IgnoreBurstEnergy = true
	s.do(action.ActionBurst, keys.Keqing)
}

// settle lets every queued hit land (the burst's last hit is 197 frames after the cast).
func (s *testSim) settle() { s.wait(240) }

func (s *testSim) char(k keys.Char) *character.CharWrapper {
	ch, ok := s.core.Player.ByKey(k)
	if !ok {
		s.t.Fatalf("%v not in team", k)
	}
	return ch
}

func (s *testSim) events(abil string) []dmgEvent {
	var out []dmgEvent
	for _, e := range s.dmg {
		if e.atk.Info.Abil == abil {
			out = append(out, e)
		}
	}
	return out
}

func (s *testSim) marked(i int) bool { return s.trgs[i].StatusIsActive(thunderbrandKey) }

// offFieldHit queues a real attack of party member idx (Physical, multiplier 1) on both enemies.
func (s *testSim) offFieldHit(idx int) {
	ai := info.AttackInfo{
		ActorIndex: idx,
		Abil:       "test attack",
		AttackTag:  attacks.AttackTagElementalArt,
		ICDTag:     attacks.ICDTagNone,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypeDefault,
		Element:    attributes.Physical,
		Mult:       1,
	}
	s.core.QueueAttack(ai, combat.NewCircleHitOnTarget(s.core.Combat.Player(), nil, 10), 0, 0)
	s.advance()
}

func approx(a, b float64) bool { return math.Abs(a-b) < 1e-9 }

const lvl10 = 9 // talent level 10 index

// ---------- the switch ----------

func TestBetaParam(t *testing.T) {
	for _, tc := range []struct {
		params map[string]int
		beta   bool
	}{{nil, false}, {map[string]int{"beta": 0}, false}, {map[string]int{"beta": 1}, true}} {
		s := newTestSim(t, kit{params: tc.params})
		if s.kq.beta != tc.beta {
			t.Errorf("params %v: beta %v", tc.params, s.kq.beta)
		}
		v, err := s.kq.Condition([]string{"beta"})
		if err != nil || v != map[bool]int{false: 0, true: 1}[tc.beta] {
			t.Errorf("params %v: .keqing.beta = %v %v", tc.params, v, err)
		}
	}
	if _, err := buildSim(kit{params: map[string]int{"beta": 2}}); err == nil ||
		!strings.Contains(err.Error(), "keqing: unknown beta kit beta=2") {
		t.Errorf("beta=2: %v", err)
	}
	// other conditions still reach the template
	s := newTestSim(t, kit{beta: true})
	if _, err := s.kq.Condition([]string{"nope"}); err == nil {
		t.Error("unknown condition accepted")
	}
}

// rotation runs a fixed rotation and returns every damage event.
func rotation(t *testing.T, k kit, team ...keys.Char) []dmgEvent {
	t.Helper()
	s := newTestSim(t, k, team...)
	if len(team) > 0 {
		s.do(action.ActionSwap, team[0])
		s.do(action.ActionSkill, team[0])
		s.do(action.ActionSwap, keys.Keqing)
	}
	s.do(action.ActionSkill, keys.Keqing)
	s.do(action.ActionAttack, keys.Keqing)
	s.do(action.ActionCharge, keys.Keqing)
	s.do(action.ActionSkill, keys.Keqing)
	s.burst()
	for range 3 {
		s.do(action.ActionAttack, keys.Keqing)
		s.do(action.ActionAttack, keys.Keqing)
		s.do(action.ActionCharge, keys.Keqing)
	}
	s.settle()
	return s.dmg
}

func sameEvents(a, b []dmgEvent) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i].f != b[i].f || a[i].target != b[i].target || a[i].dmg != b[i].dmg ||
			a[i].atk.Info.Abil != b[i].atk.Info.Abil || a[i].atk.Info.Mult != b[i].atk.Info.Mult {
			return false
		}
	}
	return true
}

// The live kit does not read Enlightenment: beta=0 is the same as no param, and with Pingmo
// (Accord, Grand Accord from her skill) the live kit marks nothing, unleashes nothing and is not
// scaled. (Bit-identity with upstream gcsim: tools/wasm-build/parity with Keqing configs.)
func TestLiveKitUnchanged(t *testing.T) {
	for _, cons := range []int{0, 2, 6} {
		for seed := int64(1); seed <= 3; seed++ {
			a := rotation(t, kit{cons: cons, seed: seed}, keys.Pingmo, keys.Bennett)
			b := rotation(t, kit{cons: cons, seed: seed, params: map[string]int{"beta": 0}}, keys.Pingmo, keys.Bennett)
			if !sameEvents(a, b) {
				t.Fatalf("C%v seed %v: beta=0 differs from no param", cons, seed)
			}
		}
	}
	s := newTestSim(t, kit{cons: 6}, keys.Pingmo)
	if s.kq.beta || s.kq.accord {
		t.Fatalf("live kit: beta %v accord %v", s.kq.beta, s.kq.accord)
	}
	s.do(action.ActionSwap, keys.Pingmo)
	s.do(action.ActionSkill, keys.Pingmo)
	if !enlightenment.GrandAccordActive(s.core) {
		t.Fatal("expected Grand Accord from Pingmo")
	}
	s.do(action.ActionSwap, keys.Keqing)
	s.do(action.ActionSkill, keys.Keqing)
	s.do(action.ActionAttack, keys.Keqing)
	s.burst()
	s.settle()
	if s.marked(0) || s.marked(1) || len(s.events(starslashAbil)) != 0 {
		t.Fatalf("live kit: marks %v %v, starslashes %v", s.marked(0), s.marked(1), len(s.events(starslashAbil)))
	}
	for _, e := range s.events("Normal 0") {
		if e.atk.Info.Mult != attack[0][0][lvl10] {
			t.Fatalf("live N1 multiplier %v, want %v", e.atk.Info.Mult, attack[0][0][lvl10])
		}
	}
	if s.kq.Stat(attributes.EM) != 100 { // DefaultProfile EM; A4 is active (8 s) but has no EM live
		t.Fatalf("live A4 EM: %v", s.kq.Stat(attributes.EM))
	}
}

// ---------- Enlightenment ----------

func TestBetaAccord(t *testing.T) {
	for _, tc := range []struct {
		team   []keys.Char
		accord bool
	}{
		{[]keys.Char{keys.Pingmo, keys.Bennett}, true},     // Pingmo is Yang and Yin
		{[]keys.Char{keys.Yelan, keys.Bennett}, true},      // Keqing Yang + Yelan Yin
		{[]keys.Char{keys.Bennett, keys.Xiangling}, false}, // Keqing alone
		{[]keys.Char{keys.Xiao, keys.Bennett}, false},      // two Yang
	} {
		s := newTestSim(t, kit{beta: true}, tc.team...)
		if s.kq.accord != tc.accord || enlightenment.HasAccord(s.core, s.kq.CharWrapper) != tc.accord {
			t.Errorf("%v: accord %v, want %v", tc.team, s.kq.accord, tc.accord)
		}
		if enlightenment.AspectOf(keys.Keqing) != enlightenment.RadiantYang {
			t.Errorf("Keqing's aspect %v", enlightenment.AspectOf(keys.Keqing))
		}
	}
}

// ---------- Thunderbrand, Sublime Starslash, Seal of Accord ----------

func TestThunderbrandFromStiletto(t *testing.T) {
	for _, tc := range []struct {
		name string
		k    kit
		team []keys.Char
		want bool
	}{
		{"beta + accord", kit{beta: true}, []keys.Char{keys.Pingmo}, true},
		{"beta, no accord", kit{beta: true}, []keys.Char{keys.Bennett}, false},
		{"live + accord", kit{}, []keys.Char{keys.Pingmo}, false},
	} {
		s := newTestSim(t, tc.k, tc.team...)
		s.do(action.ActionSkill, keys.Keqing)
		s.wait(skillHitmark)
		if s.marked(0) != tc.want || s.marked(1) != tc.want {
			t.Fatalf("%v: marks %v %v", tc.name, s.marked(0), s.marked(1))
		}
		if !tc.want {
			continue
		}
		// 10 s
		s.wait(thunderbrandDuration - 30)
		if !s.marked(0) {
			t.Fatalf("%v: mark gone before 10 s", tc.name)
		}
		s.wait(60)
		if s.marked(0) || s.marked(1) {
			t.Fatalf("%v: mark still there after 10 s", tc.name)
		}
	}
}

func TestBurstFinalStrike(t *testing.T) {
	// Accord, no mark: the final strike applies Thunderbrand, no Starslash
	s := newTestSim(t, kit{beta: true}, keys.Pingmo)
	s.burst()
	s.settle()
	if n := len(s.events(starslashAbil)); n != 0 || !s.marked(0) || !s.marked(1) {
		t.Fatalf("unmarked: starslashes %v, marks %v %v", n, s.marked(0), s.marked(1))
	}

	// Accord, marked by the stiletto: one Starslash per marked opponent, the marks stay
	s = newTestSim(t, kit{beta: true}, keys.Pingmo)
	s.do(action.ActionSkill, keys.Keqing)
	s.burst()
	s.settle()
	ss := s.events(starslashAbil)
	if len(ss) != 2 || ss[0].target == ss[1].target {
		t.Fatalf("marked: %v starslashes", len(ss))
	}
	final := s.events("Starward Sword (Last Attack)")
	if len(final) != 2 || ss[0].f-final[0].f != starslashDelay {
		t.Fatalf("starslash %v frames after the final strike, want %v", ss[0].f-final[0].f, starslashDelay)
	}
	ai := ss[0].atk.Info
	if ai.Mult != 2.8 || ai.AttackTag != attacks.AttackTagElementalArt || ai.Element != attributes.Electro ||
		ai.ICDTag != attacks.ICDTagNone || ai.Durability != 25 || ai.ActorIndex != 0 {
		t.Fatalf("starslash info %+v", ai)
	}
	if !s.marked(0) || !s.marked(1) {
		t.Fatal("the burst consumed the mark")
	}

	// no Accord: the final strike does nothing extra
	s = newTestSim(t, kit{beta: true}, keys.Bennett)
	s.kq.applyThunderbrand(s.trgs[0], "test")
	s.burst()
	s.settle()
	if n := len(s.events(starslashAbil)); n != 0 || s.marked(1) {
		t.Fatalf("no accord: starslashes %v, mark on the other %v", n, s.marked(1))
	}
}

func TestSealOfAccord(t *testing.T) {
	s := newTestSim(t, kit{beta: true}, keys.Pingmo)
	s.do(action.ActionAttack, keys.Keqing)
	s.do(action.ActionCharge, keys.Keqing)
	s.settle()
	if n := len(s.events(starslashAbil)); n != 0 {
		t.Fatalf("no mark: %v starslashes", n)
	}

	s.do(action.ActionSkill, keys.Keqing) // marks both
	s.wait(skillHitmark)
	f0 := s.core.F
	s.do(action.ActionAttack, keys.Keqing)
	s.do(action.ActionCharge, keys.Keqing) // the stiletto CA: Thunderclap Slash + Seal of Accord
	s.wait(60)
	ss := s.events(starslashAbil)
	if len(ss) != 1 || ss[0].target != 0 || s.marked(0) || !s.marked(1) {
		t.Fatalf("first CA: %v starslashes (target %v), marks %v %v", len(ss), ss, s.marked(0), s.marked(1))
	}
	if ss[0].f <= f0 {
		t.Fatal("starslash before the CA")
	}
	// the next CA: the primary target has no mark, the closest marked opponent does
	s.do(action.ActionAttack, keys.Keqing)
	s.do(action.ActionCharge, keys.Keqing)
	s.wait(60)
	ss = s.events(starslashAbil)
	if len(ss) != 2 || ss[1].target != 1 || s.marked(1) {
		t.Fatalf("second CA: %v starslashes, mark %v", len(ss), s.marked(1))
	}
	s.do(action.ActionAttack, keys.Keqing)
	s.do(action.ActionCharge, keys.Keqing)
	s.wait(60)
	if n := len(s.events(starslashAbil)); n != 2 {
		t.Fatalf("third CA without marks: %v starslashes", n)
	}

	// no Accord: a marked target does nothing on CA
	s = newTestSim(t, kit{beta: true}, keys.Bennett)
	s.kq.applyThunderbrand(s.trgs[0], "test")
	s.do(action.ActionAttack, keys.Keqing)
	s.do(action.ActionCharge, keys.Keqing)
	s.wait(60)
	if n := len(s.events(starslashAbil)); n != 0 || !s.marked(0) {
		t.Fatalf("no accord: %v starslashes, mark %v", n, s.marked(0))
	}
}

// ---------- Grand Accord ----------

func TestGrandAccordScaling(t *testing.T) {
	run := func(k kit, ga bool) *testSim {
		s := newTestSim(t, k, keys.Pingmo)
		if ga {
			s.do(action.ActionSwap, keys.Pingmo)
			s.do(action.ActionSkill, keys.Pingmo)
			s.do(action.ActionSwap, keys.Keqing)
		}
		s.do(action.ActionSkill, keys.Keqing) // stiletto (skill), marks
		s.do(action.ActionAttack, keys.Keqing)
		s.do(action.ActionCharge, keys.Keqing) // CA + Thunderclap + Seal of Accord Starslash
		s.do(action.ActionSkill, keys.Keqing)  // fresh stiletto, marks again
		s.do(action.ActionSkill, keys.Keqing)  // recast: slashing
		s.burst()
		s.settle()
		if enlightenment.GrandAccordActive(s.core) != ga {
			t.Fatalf("grand accord %v, want %v", enlightenment.GrandAccordActive(s.core), ga)
		}
		return s
	}
	want := map[string]struct {
		base   float64
		factor float64
	}{
		"Normal 0":                           {attack[0][0][lvl10], 1.15},
		"Charge 0":                           {charge[0][lvl10], 1.15},
		"Charge 1":                           {charge[1][lvl10], 1.15},
		"Thunderclap Slash":                  {skillCA[lvl10], 1.25},
		"Stellar Restoration":                {skill[lvl10], 1.25},
		"Stellar Restoration (Slashing)":     {skillPress[lvl10], 1.25},
		"Starward Sword (Initial)":           {burstInitial[lvl10], 1.25},
		"Starward Sword (Consecutive Slash)": {burstDot[lvl10], 1.25},
		"Starward Sword (Last Attack)":       {burstFinal[lvl10], 1.25},
		starslashAbil:                        {2.8, 1.25},
	}
	for _, tc := range []struct {
		name string
		k    kit
		ga   bool
	}{
		{"beta, grand accord", kit{beta: true}, true},
		{"beta, no grand accord", kit{beta: true}, false},
		{"live, grand accord", kit{}, true},
	} {
		s := run(tc.k, tc.ga)
		for abil, w := range want {
			evts := s.events(abil)
			if len(evts) == 0 {
				if abil == starslashAbil && !tc.k.beta {
					continue
				}
				t.Fatalf("%v: no %v hit", tc.name, abil)
			}
			m := w.base
			if tc.k.beta && tc.ga {
				m *= w.factor
			}
			for _, e := range evts {
				if !approx(e.atk.Info.Mult, m) {
					t.Errorf("%v: %v multiplier %v, want %v", tc.name, abil, e.atk.Info.Mult, m)
				}
			}
		}
	}

	// Keqing (Radiant Yang) + Yelan (Profound Yin) within 30 s: the beta kit tracks Grand Accord itself
	s := newTestSim(t, kit{beta: true}, keys.Yelan)
	s.do(action.ActionSkill, keys.Keqing)
	if enlightenment.GrandAccordActive(s.core) {
		t.Fatal("grand accord from Keqing alone")
	}
	s.do(action.ActionSwap, keys.Yelan)
	s.do(action.ActionSkill, keys.Yelan)
	if !enlightenment.GrandAccordActive(s.core) {
		t.Fatal("no grand accord from Keqing + Yelan")
	}
}

// ---------- ascension and constellations ----------

func TestBetaA4EM(t *testing.T) {
	for _, beta := range []bool{false, true} {
		s := newTestSim(t, kit{beta: beta})
		em, cr := s.kq.Stat(attributes.EM), s.kq.Stat(attributes.CR)
		s.burst()
		gotEM, gotCR := s.kq.Stat(attributes.EM)-em, s.kq.Stat(attributes.CR)-cr
		wantEM := 0.0
		if beta {
			wantEM = 80
		}
		if !approx(gotEM, wantEM) || !approx(gotCR, 0.15) {
			t.Errorf("beta %v: A4 EM +%v CR +%v", beta, gotEM, gotCR)
		}
	}
}

func TestBetaC1(t *testing.T) {
	for _, tc := range []struct {
		name string
		k    kit
		team keys.Char
		want float64
	}{
		{"beta C1 + accord", kit{beta: true, cons: 1}, keys.Pingmo, 0.15},
		{"beta C0 + accord", kit{beta: true}, keys.Pingmo, 0},
		{"beta C1, no accord", kit{beta: true, cons: 1}, keys.Bennett, 0},
		{"live C1 + accord", kit{cons: 1}, keys.Pingmo, 0},
	} {
		s := newTestSim(t, tc.k, tc.team)
		e0 := s.kq.Stat(attributes.ElectroP)
		s.do(action.ActionSkill, keys.Keqing)
		s.wait(skillHitmark)
		if got := s.kq.Stat(attributes.ElectroP) - e0; !approx(got, tc.want) {
			t.Fatalf("%v: Electro DMG +%v, want +%v", tc.name, got, tc.want)
		}
		if tc.want == 0 {
			continue
		}
		s.wait(betaC1Duration - 30)
		if !s.kq.StatusIsActive(betaC1ElectroKey) {
			t.Fatalf("%v: C1 bonus gone before 10 s", tc.name)
		}
		s.wait(60)
		if s.kq.StatusIsActive(betaC1ElectroKey) {
			t.Fatalf("%v: C1 bonus after 10 s", tc.name)
		}
	}
}

func TestBetaC2(t *testing.T) {
	// 100% particle chance: the first Normal Attack hit on an Electro-affected opponent always procs
	procs := map[bool]int{}
	for seed := int64(1); seed <= 20; seed++ {
		for _, beta := range []bool{false, true} {
			s := newTestSim(t, kit{beta: beta, cons: 2, seed: seed}, keys.Bennett)
			s.do(action.ActionSkill, keys.Keqing) // Electro on both
			s.wait(skillHitmark)
			if !s.trgs[0].AuraContains(attributes.Electro) {
				t.Fatal("no Electro aura")
			}
			s.do(action.ActionAttack, keys.Keqing)
			s.wait(20)
			if s.kq.StatusIsActive(c2ICDKey) {
				procs[beta]++
			}
		}
	}
	if procs[true] != 20 || procs[false] == 0 || procs[false] == 20 {
		t.Fatalf("procs in 20 seeds: beta %v, live %v", procs[true], procs[false])
	}

	// first strike: no Accord needed. Unmarked opponents get Thunderbrand (no Starslash: the final
	// strike needs Accord) ...
	s := newTestSim(t, kit{beta: true, cons: 2}, keys.Bennett)
	s.burst()
	s.settle()
	if n := len(s.events(starslashAbil)); n != 0 || !s.marked(0) || !s.marked(1) {
		t.Fatalf("C2 no accord, unmarked: %v starslashes, marks %v %v", n, s.marked(0), s.marked(1))
	}
	// ... marked opponents get a Starslash each from the first strike
	s = newTestSim(t, kit{beta: true, cons: 2}, keys.Bennett)
	s.kq.applyThunderbrand(s.trgs[0], "test")
	s.kq.applyThunderbrand(s.trgs[1], "test")
	s.burst()
	s.settle()
	ss := s.events(starslashAbil)
	first := s.events("Starward Sword (Initial)")
	if len(ss) != 2 || ss[0].f-first[0].f != starslashDelay {
		t.Fatalf("C2 no accord, marked: %v starslashes", len(ss))
	}
	// with Accord: first and final strike on the stiletto's marks (not consumed) = 4
	s = newTestSim(t, kit{beta: true, cons: 2}, keys.Pingmo)
	s.do(action.ActionSkill, keys.Keqing)
	s.burst()
	s.settle()
	if n := len(s.events(starslashAbil)); n != 4 {
		t.Fatalf("C2 + accord: %v starslashes, want 4", n)
	}
	// with Accord, unmarked: first strike marks, final strike unleashes = 2
	s = newTestSim(t, kit{beta: true, cons: 2}, keys.Pingmo)
	s.burst()
	s.settle()
	if n := len(s.events(starslashAbil)); n != 2 {
		t.Fatalf("C2 + accord, unmarked: %v starslashes, want 2", n)
	}
	// beta C1 without C2: the first strike does nothing
	s = newTestSim(t, kit{beta: true, cons: 1}, keys.Bennett)
	s.burst()
	s.settle()
	if s.marked(0) {
		t.Fatal("C1: the first strike marked")
	}
}

func TestBetaC4(t *testing.T) {
	// off-field hit on a marked opponent → Normal/Charged Attack DMG +20% for 10 s
	n1 := func(k kit, team []keys.Char, prep func(s *testSim)) (*testSim, float64) {
		s := newTestSim(t, k, team...)
		s.do(action.ActionSkill, keys.Keqing)
		s.wait(skillHitmark)
		prep(s)
		s.do(action.ActionAttack, keys.Keqing)
		s.wait(20)
		evts := s.events("Normal 0")
		if len(evts) == 0 {
			t.Fatal("no N1")
		}
		return s, evts[0].dmg
	}
	beta := kit{beta: true, cons: 4, noCrit: true}
	team := []keys.Char{keys.Pingmo, keys.Bennett}
	_, base := n1(beta, team, func(*testSim) {})
	s, buffed := n1(beta, team, func(s *testSim) { s.offFieldHit(2) }) // Bennett, off field
	if !approx(buffed/base, 1.2) || !s.kq.StatusIsActive(betaC4NAKey) {
		t.Fatalf("off-field hit: N1 ×%v, want ×1.2", buffed/base)
	}
	if d := s.kq.StatusDuration(betaC4NAKey); d > betaC4NADuration || d < betaC4NADuration-60 {
		t.Fatalf("C4 duration left %v", d)
	}
	// Keqing's own (on-field) hit does not trigger it
	s, _ = n1(beta, team, func(s *testSim) { s.offFieldHit(0) })
	if s.kq.StatusIsActive(betaC4NAKey) {
		t.Fatal("on-field hit triggered C4")
	}
	// no mark (no Accord, so the stiletto marks nothing): nothing
	s, _ = n1(beta, []keys.Char{keys.Bennett, keys.Xiangling}, func(s *testSim) { s.offFieldHit(1) })
	if s.kq.StatusIsActive(betaC4NAKey) {
		t.Fatal("hit on an unmarked opponent triggered C4")
	}
	// live C4: nothing new
	s, _ = n1(kit{cons: 4}, team, func(s *testSim) { s.offFieldHit(2) })
	if s.kq.StatusIsActive(betaC4NAKey) || s.kq.StatusIsActive(betaC4AccordKey) {
		t.Fatal("live C4 got beta buffs")
	}

	// Accord: Enlightened members' Skill and Burst DMG +20% (Pingmo and Keqing, not Bennett)
	s = newTestSim(t, beta, team...)
	for _, k := range team {
		want := k == keys.Pingmo
		if s.char(k).StatusIsActive(betaC4AccordKey) != want {
			t.Fatalf("%v: accord buff %v", k, !want)
		}
	}
	if !s.kq.StatusIsActive(betaC4AccordKey) {
		t.Fatal("Keqing has no accord buff")
	}
	skillDmg := func(k kit) float64 {
		s := newTestSim(t, k, team...)
		s.do(action.ActionSkill, keys.Keqing)
		s.wait(skillHitmark)
		return s.events("Stellar Restoration")[0].dmg
	}
	if r := skillDmg(beta) / skillDmg(kit{beta: true, cons: 3, noCrit: true}); !approx(r, 1.2) {
		t.Fatalf("C4 accord: skill DMG ×%v, want ×1.2", r)
	}
	// no Accord: no skill/burst buff
	s = newTestSim(t, beta, keys.Bennett)
	if s.kq.StatusIsActive(betaC4AccordKey) {
		t.Fatal("accord buff without Accord")
	}
}

func TestBetaC6(t *testing.T) {
	for _, beta := range []bool{false, true} {
		s := newTestSim(t, kit{beta: beta, cons: 6})
		cd, el := s.kq.Stat(attributes.CD), s.kq.Stat(attributes.ElectroP)
		s.do(action.ActionAttack, keys.Keqing)
		s.do(action.ActionSkill, keys.Keqing)
		wantCD := 0.0
		if beta {
			wantCD = 0.12
		}
		if got := s.kq.Stat(attributes.CD) - cd; !approx(got, wantCD) {
			t.Errorf("beta %v: CRIT DMG +%v, want +%v", beta, got, wantCD)
		}
		if got := s.kq.Stat(attributes.ElectroP) - el; !approx(got, 0.12) {
			t.Errorf("beta %v: Electro DMG +%v, want +0.12", beta, got)
		}
		s.wait(480)
		if got := s.kq.Stat(attributes.CD) - cd; !approx(got, 0) {
			t.Errorf("beta %v: CRIT DMG +%v after 8 s", beta, got)
		}
	}
}

// The beta multiplier tables equal the live ones (docs/beta/keqing-7.3.50.md, level 10).
func TestTablesMatchBetaData(t *testing.T) {
	for name, tc := range map[string]struct{ got, want float64 }{
		"N1": {attack[0][0][lvl10], 0.8109}, "N2": {attack[1][0][lvl10], 0.8109}, "N3": {attack[2][0][lvl10], 1.0761},
		"N4a": {attack[3][0][lvl10], 0.6222}, "N4b": {attack[3][1][lvl10], 0.68}, "N5": {attack[4][0][lvl10], 1.3243},
		"CAa": {charge[0][lvl10], 1.5181}, "CAb": {charge[1][lvl10], 1.7},
		"stiletto": {skill[lvl10], 0.9072}, "slashing": {skillPress[lvl10], 3.024}, "thunderclap": {skillCA[lvl10], 1.512},
		"burst": {burstInitial[lvl10], 1.584}, "consecutive": {burstDot[lvl10], 0.432}, "last": {burstFinal[lvl10], 3.3984},
	} {
		if !approx(tc.got, tc.want) {
			t.Errorf("%v: %v, beta data %v", name, tc.got, tc.want)
		}
	}
}
