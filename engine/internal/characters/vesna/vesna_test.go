package vesna

import (
	"errors"
	"math"
	"strings"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/odette"
	_ "github.com/genshinsim/gcsim/internal/characters/sucrose"
	_ "github.com/genshinsim/gcsim/internal/weapons/sword/dullblade"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/reactable"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

const frameLimit = 20000

type testSim struct {
	t     *testing.T
	core  *core.Core
	vesna *char
	trgs  []*enemy.Enemy
}

// newTestSim builds a core with Vesna (first, active) plus the given team members and two enemies
// at the same spot.
func newTestSim(t *testing.T, cons int, team ...keys.Char) *testSim {
	t.Helper()
	c, err := core.New(core.Opt{Seed: 1, Debug: true, Delays: info.Delays{Swap: 1}})
	if err != nil {
		t.Fatalf("core.New: %v", err)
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

	for i, k := range append([]keys.Char{keys.Vesna}, team...) {
		prof := testhelper.DefaultProfile(k, keys.DullBlade)
		if i == 0 {
			prof.Base.Cons = cons
		}
		if _, err := c.AddChar(prof); err != nil {
			t.Fatalf("AddChar %v: %v", k, err)
		}
	}
	c.Player.SetActive(0)
	if err := c.Init(); err != nil {
		t.Fatalf("core.Init: %v", err)
	}
	c.Combat.DefaultTarget = trgs[0].Key()

	v, ok := c.Player.ByIndex(0).Character.(*char)
	if !ok {
		t.Fatalf("first character is not vesna")
	}
	s := &testSim{t: t, core: c, vesna: v, trgs: trgs}
	s.advance()
	return s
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

func (s *testSim) ready(a action.Action) bool {
	ok, _ := s.vesna.ActionReady(a, nil)
	return ok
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

// settle lets all queued hits land.
func (s *testSim) settle() { s.wait(120) }

func (s *testSim) essence() float64 { return s.vesna.essence() }

func approx(a, b float64) bool { return math.Abs(a-b) < 1e-9 }

func TestArmedEntryGivesTwoEssence(t *testing.T) {
	s := newTestSim(t, 0)
	if s.vesna.armed() || s.essence() != 0 {
		t.Fatalf("expected not armed with 0 essence before the skill")
	}
	s.do(action.ActionSkill, keys.Vesna)
	if !s.vesna.armed() {
		t.Fatalf("expected Armed for Action after the skill")
	}
	if !approx(s.essence(), 2) {
		t.Fatalf("expected 2 Sword Essence after entering Armed for Action, got %v", s.essence())
	}
	if lvl, _ := s.vesna.Condition([]string{"windborne-level"}); lvl != 1 {
		t.Fatalf("expected next Windborne Sword level 1, got %v", lvl)
	}

	// the mode ends after 15s (plus hitlag) and clears Essence
	s.wait(armedDuration + 60)
	if s.vesna.armed() {
		t.Fatalf("expected Armed for Action to end after its duration")
	}
	if s.essence() != 0 {
		t.Fatalf("expected Essence cleared on exit, got %v", s.essence())
	}
}

func TestPinionsRefillEssenceAndInfusion(t *testing.T) {
	s := newTestSim(t, 0)

	normalElements := map[attributes.Element]int{}
	pinionHits := 0
	s.core.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.AttackTag == attacks.AttackTagNormal {
			normalElements[atk.Info.Element]++
		}
		if atk.Info.Abil == "Wind Pinion" {
			pinionHits++
		}
	}, "test")

	// outside Armed for Action: physical hits, no pinions
	s.do(action.ActionAttack, keys.Vesna)
	s.settle()
	if normalElements[attributes.Physical] == 0 || normalElements[attributes.Anemo] != 0 || pinionHits != 0 {
		t.Fatalf("expected physical NA without pinions before the skill: %v, pinions %v", normalElements, pinionHits)
	}
	s.vesna.ResetNormalCounter()

	s.do(action.ActionSkill, keys.Vesna)
	s.settle()
	start := s.vesna.essencePts
	if start != 2*essencePerStack {
		t.Fatalf("expected 12 essence points, got %v", start)
	}
	clear(normalElements)

	// N1, N2, N3 (2 hits) = 4 hits = 4 pinions = 4/6 Essence, even with 2 enemies hit by each attack
	for range 3 {
		s.do(action.ActionAttack, keys.Vesna)
	}
	s.settle()
	if got := s.vesna.essencePts - start; got != 4 {
		t.Fatalf("expected 4 essence points (one per hit instance) from 4 NA hits, got %v", got)
	}
	if !approx(s.essence(), 2+4.0/6) {
		t.Fatalf("expected %v Essence, got %v", 2+4.0/6, s.essence())
	}
	if normalElements[attributes.Physical] != 0 || normalElements[attributes.Anemo] == 0 {
		t.Fatalf("expected Anemo NA while Armed: %v", normalElements)
	}
	// 4 pinions, each hitting both enemies
	if pinionHits != 8 {
		t.Fatalf("expected 8 pinion hits (4 pinions x 2 enemies), got %v", pinionHits)
	}

	// Essence is capped at 3
	for range 6 {
		s.do(action.ActionAttack, keys.Vesna)
	}
	s.settle()
	if !approx(s.essence(), 3) {
		t.Fatalf("expected Essence capped at 3, got %v", s.essence())
	}
}

func TestWindborneProgressionAndExit(t *testing.T) {
	s := newTestSim(t, 0)
	s.do(action.ActionSkill, keys.Vesna)

	var abils []string
	s.core.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		e := args[0].(*enemy.Enemy)
		if e.Key() != s.trgs[0].Key() {
			return
		}
		atk := args[1].(*info.AttackEvent)
		abils = append(abils, atk.Info.Abil)
	}, "test")

	wantLevels := []int{1, 2, 3, 3, 3}
	for i, lvl := range wantLevels {
		if got, _ := s.vesna.Condition([]string{"windborne-level"}); got != lvl {
			t.Fatalf("cast %v: expected Windborne level %v, got %v", i, lvl, got)
		}
		s.vesna.essencePts = maxEssence // keep enough Essence: this test is about levels
		s.do(action.ActionSkill, keys.Vesna)
		if i == len(wantLevels)-1 {
			break // the mode (and its Essence) ends with the last cast
		}
		if got := s.vesna.essencePts; got != maxEssence-essencePerStack {
			t.Fatalf("cast %v: expected 1 Essence consumed, have %v points", i, got)
		}
		if !s.vesna.armed() {
			t.Fatalf("cast %v: expected to still be Armed", i)
		}
	}
	s.settle()
	if s.vesna.armed() {
		t.Fatalf("expected Armed for Action to end after the 3rd Lv. 3 Windborne Sword")
	}
	if s.essence() != 0 {
		t.Fatalf("expected Essence cleared on exit, got %v", s.essence())
	}
	if s.ready(action.ActionSkill) {
		t.Fatalf("expected the skill to be on cooldown after leaving Armed for Action")
	}

	count := func(prefix string) int {
		n := 0
		for _, a := range abils {
			if strings.HasPrefix(a, prefix) {
				n++
			}
		}
		return n
	}
	if n := count("Windborne Sword Lv. 1"); n != 1 {
		t.Errorf("expected 1 Lv. 1 hit, got %v", n)
	}
	if n := count("Windborne Sword Lv. 2 Spirit Blade"); n != 1 {
		t.Errorf("expected 1 Lv. 2 Spirit Blade hit, got %v", n)
	}
	if n := count("Windborne Sword Lv. 3 Spirit Blade (Final)"); n != 3 {
		t.Errorf("expected 3 Lv. 3 final hits, got %v", n)
	}
	if n := count("Windborne Sword Lv. 3 Spirit Blade") - count("Windborne Sword Lv. 3 Spirit Blade (Final)"); n != 12 {
		t.Errorf("expected 12 Lv. 3 Spirit Blade hits, got %v", n)
	}
}

func TestWindborneNeedsEssence(t *testing.T) {
	s := newTestSim(t, 0)
	s.do(action.ActionSkill, keys.Vesna)
	s.do(action.ActionSkill, keys.Vesna) // Lv1
	s.do(action.ActionSkill, keys.Vesna) // Lv2
	if s.essence() != 0 {
		t.Fatalf("expected 0 Essence after two Windborne Swords, got %v", s.essence())
	}
	if s.ready(action.ActionSkill) {
		t.Fatalf("expected Windborne Sword to be unavailable without Essence")
	}
	if !s.vesna.armed() {
		t.Fatalf("expected to still be Armed")
	}
}

func TestC1FourLv3AndFreeFirst(t *testing.T) {
	s := newTestSim(t, 1)
	s.do(action.ActionSkill, keys.Vesna)
	s.do(action.ActionSkill, keys.Vesna) // Lv1
	s.do(action.ActionSkill, keys.Vesna) // Lv2
	if s.essence() != 0 {
		t.Fatalf("expected 0 Essence, got %v", s.essence())
	}
	// first Lv. 3 is free at C1
	if !s.ready(action.ActionSkill) {
		t.Fatalf("expected the first Lv. 3 Windborne Sword to be usable without Essence at C1")
	}
	s.do(action.ActionSkill, keys.Vesna)
	if s.essence() != 0 || s.vesna.lv3Uses != 1 {
		t.Fatalf("expected a free Lv. 3 (essence %v, lv3 uses %v)", s.essence(), s.vesna.lv3Uses)
	}
	if s.ready(action.ActionSkill) {
		t.Fatalf("expected the second Lv. 3 to need Essence")
	}

	for i := 2; i <= 4; i++ {
		if !s.vesna.armed() {
			t.Fatalf("expected to still be Armed before Lv. 3 use %v", i)
		}
		s.vesna.essencePts = essencePerStack
		s.do(action.ActionSkill, keys.Vesna)
		if s.essence() != 0 {
			t.Fatalf("Lv. 3 use %v should consume 1 Essence", i)
		}
	}
	s.settle()
	if s.vesna.lv3Uses != 4 {
		t.Fatalf("expected 4 Lv. 3 uses at C1, got %v", s.vesna.lv3Uses)
	}
	if s.vesna.armed() {
		t.Fatalf("expected Armed for Action to end after the 4th Lv. 3 Windborne Sword")
	}

	// C1 +20% Stellar Swirl reaction DMG only while Armed
	ai := info.AttackInfo{AttackTag: attacks.AttackTagDirectStellarSwirl}
	if b := s.vesna.ReactBonus(ai); b != 0 {
		t.Fatalf("expected no C1 bonus outside Armed, got %v", b)
	}
	s.vesna.enterArmed()
	if b := s.vesna.ReactBonus(ai); !approx(b, 0.2) {
		t.Fatalf("expected C1 +20%% Stellar Swirl DMG while Armed, got %v", b)
	}
}

func TestA1StacksAndClear(t *testing.T) {
	s := newTestSim(t, 0, keys.Sucrose)
	s.do(action.ActionSkill, keys.Vesna)
	if n := s.vesna.a1Count(); n != 0 {
		t.Fatalf("expected 0 stacks after The Art of Victory, got %v", n)
	}
	s.do(action.ActionSkill, keys.Vesna) // Lv1
	if n := s.vesna.a1Count(); n != 1 {
		t.Fatalf("expected 1 stack after Windborne Sword, got %v", n)
	}
	s.do(action.ActionBurst, keys.Vesna)
	if n := s.vesna.a1Count(); n != 2 {
		t.Fatalf("expected 2 stacks after the burst, got %v", n)
	}
	if m := s.vesna.a1SpiritBladeMult(); !approx(m, 1.2) {
		t.Fatalf("expected Spirit Blade multiplier 1.2, got %v", m)
	}

	// using The Art of Victory again clears the stacks
	for s.vesna.Cooldown(action.ActionSkill) > 0 || s.vesna.useWindborne() {
		s.advance()
		if s.core.F > frameLimit {
			t.Fatalf("skill never came off cooldown")
		}
	}
	if n := s.vesna.a1Count(); n != 2 {
		t.Fatalf("expected the 2 stacks (20s) to outlast the skill cooldown (18s), got %v", n)
	}
	s.do(action.ActionSkill, keys.Vesna)
	if n := s.vesna.a1Count(); n != 0 {
		t.Fatalf("expected stacks cleared by The Art of Victory, got %v", n)
	}

	// leaving the field clears them too
	s.do(action.ActionSkill, keys.Vesna) // Lv1
	if n := s.vesna.a1Count(); n != 1 {
		t.Fatalf("expected 1 stack, got %v", n)
	}
	s.do(action.ActionSwap, keys.Sucrose)
	if n := s.vesna.a1Count(); n != 0 {
		t.Fatalf("expected stacks cleared on swap out, got %v", n)
	}

	// stacks expire after 20s each
	s.vesna.a1AddStack()
	s.wait(a1Duration + 1)
	if n := s.vesna.a1Count(); n != 0 {
		t.Fatalf("expected the stack to expire after 20s, got %v", n)
	}
}

func TestC2MaxStacksOnArmed(t *testing.T) {
	s := newTestSim(t, 2)
	atkBefore := s.vesna.TotalAtk()
	s.do(action.ActionSkill, keys.Vesna)
	if n := s.vesna.a1Count(); n != a1MaxStacks {
		t.Fatalf("expected %v stacks on entering Armed at C2, got %v", a1MaxStacks, n)
	}
	if m := s.vesna.a1SpiritBladeMult(); !approx(m, 1.6) {
		t.Fatalf("expected Spirit Blade multiplier 1.6, got %v", m)
	}
	base := s.vesna.Stat(attributes.BaseATK)
	if got := s.vesna.TotalAtk() - atkBefore; !approx(got, 0.4*base) {
		t.Fatalf("expected C2 +40%% ATK (%v), got %v", 0.4*base, got)
	}
	// a 7th stack replaces the oldest, the count stays at 6
	s.do(action.ActionSkill, keys.Vesna)
	if n := s.vesna.a1Count(); n != a1MaxStacks {
		t.Fatalf("expected stacks to stay at %v, got %v", a1MaxStacks, n)
	}
}

func TestBurstGivesEssence(t *testing.T) {
	s := newTestSim(t, 0)
	s.do(action.ActionBurst, keys.Vesna)
	if !approx(s.essence(), 1) {
		t.Fatalf("expected 1 Essence from the burst outside Armed, got %v", s.essence())
	}
	s.do(action.ActionSkill, keys.Vesna)
	if !approx(s.essence(), 3) {
		t.Fatalf("expected 1 + 2 = 3 Essence after the skill, got %v", s.essence())
	}
	s.vesna.essencePts = 2 * essencePerStack
	s.core.Flags.IgnoreBurstEnergy = true
	s.vesna.ResetActionCooldown(action.ActionBurst)
	s.do(action.ActionBurst, keys.Vesna)
	if !approx(s.essence(), 3) {
		t.Fatalf("expected 2 + 1 = 3 Essence after the burst while Armed, got %v", s.essence())
	}
}

func TestSpiritBladeStellarSwirlVariant(t *testing.T) {
	s := newTestSim(t, 0)
	s.do(action.ActionSkill, keys.Vesna)
	s.do(action.ActionSkill, keys.Vesna) // Lv1 -> 1 A1 stack

	var blade *info.AttackEvent
	s.core.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if strings.HasPrefix(atk.Info.Abil, "Windborne Sword Lv. 2 Spirit Blade") && blade == nil {
			cpy := *atk
			blade = &cpy
		}
	}, "test")

	// keep Radiance: Stellar Swirl up for the whole cast
	for _, ch := range s.core.Player.Chars() {
		ch.AddStatus(reactable.RadianceSwirlKey, 8*60, false)
	}
	s.do(action.ActionSkill, keys.Vesna) // Lv2 -> 2 A1 stacks
	s.settle()

	if blade == nil {
		t.Fatalf("no Lv. 2 Spirit Blade hit")
	}
	if blade.Info.AttackTag != attacks.AttackTagDirectStellarSwirl {
		t.Fatalf("expected a direct Stellar Swirl hit during Radiance, got tag %v (%v)", blade.Info.AttackTag, blade.Info.Abil)
	}
	wantMult := windborne2BladeSSw[s.vesna.TalentLvlSkill()] * 1.2
	if !approx(blade.Info.Mult, wantMult) {
		t.Fatalf("expected Mult %v (A1 x1.2), got %v", wantMult, blade.Info.Mult)
	}
	if blade.Info.Durability != 0 || blade.Info.IgnoreDefPercent != 1 {
		t.Fatalf("expected no gauge and DEF ignore on the Stellar Swirl variant")
	}
	wantBase := min(s.vesna.TotalAtk()/100*0.007, 0.14)
	if !approx(blade.Info.BaseDmgBonus, wantBase) {
		t.Fatalf("expected Stellar Jubilee base DMG bonus %v, got %v", wantBase, blade.Info.BaseDmgBonus)
	}
}

func TestC6Transpose(t *testing.T) {
	s := newTestSim(t, 6)
	transposeHits := 0
	s.core.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if strings.HasPrefix(atk.Info.Abil, "Windborne Sword: Transpose") {
			transposeHits++
		}
	}, "test")

	s.do(action.ActionSkill, keys.Vesna)
	s.do(action.ActionSkill, keys.Vesna) // Lv1
	s.do(action.ActionSkill, keys.Vesna) // Lv2
	s.vesna.essencePts = maxEssence
	s.do(action.ActionSkill, keys.Vesna) // Lv3
	if ok, _ := s.vesna.Condition([]string{"transpose"}); ok != true {
		t.Fatalf("expected the Transpose window after a Lv. 3 Windborne Sword")
	}
	// (C1 made that Lv. 3 free; empty the Essence so the pinion's +1/6 is visible)
	s.vesna.essencePts = 0
	pts := s.vesna.essencePts
	s.do(action.ActionAttack, keys.Vesna) // Transpose instead of N1
	s.settle()
	if transposeHits == 0 {
		t.Fatalf("expected Transpose hits")
	}
	if ok, _ := s.vesna.Condition([]string{"transpose"}); ok != false {
		t.Fatalf("expected the Transpose window to be consumed")
	}
	// Armed: Transpose also summons one pinion
	if s.vesna.essencePts != pts+pinionEssence {
		t.Fatalf("expected one pinion from Transpose while Armed (%v -> %v)", pts, s.vesna.essencePts)
	}
}

// Runs a Stellar Swirl team for 90s of game time with every constellation to make sure nothing
// panics and that Stellar Swirl reactions and Vesna's direct Stellar Swirl hits happen.
func TestFullRotationNoPanic(t *testing.T) {
	for _, cons := range []int{0, 6} {
		s := newTestSim(t, cons, keys.Odette, keys.Sucrose)
		s.core.Flags.IgnoreBurstEnergy = true

		swirls := 0
		directSSw := 0
		s.core.Events.Subscribe(event.OnStellarSwirl, func(args ...any) { swirls++ }, "test-ssw")
		s.core.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
			atk := args[1].(*info.AttackEvent)
			if atk.Info.ActorIndex == s.vesna.Index() && atk.Info.AttackTag == attacks.AttackTagDirectStellarSwirl {
				directSSw++
			}
		}, "test-direct")

		for s.core.F < 90*60 {
			s.do(action.ActionSwap, keys.Odette)
			s.do(action.ActionSkill, keys.Odette)
			s.do(action.ActionSwap, keys.Sucrose)
			s.do(action.ActionSkill, keys.Sucrose)
			s.do(action.ActionSwap, keys.Vesna)
			s.do(action.ActionBurst, keys.Vesna)
			s.do(action.ActionSkill, keys.Vesna)
			for range 4 {
				s.do(action.ActionAttack, keys.Vesna)
			}
			s.do(action.ActionCharge, keys.Vesna)
			for range 5 {
				if !s.vesna.useWindborne() || !s.ready(action.ActionSkill) {
					s.do(action.ActionAttack, keys.Vesna)
					s.do(action.ActionAttack, keys.Vesna)
					continue
				}
				s.do(action.ActionSkill, keys.Vesna)
			}
			s.do(action.ActionAttack, keys.Vesna)
		}
		s.settle()

		if swirls == 0 {
			t.Errorf("C%v: expected Stellar Swirl reactions", cons)
		}
		if directSSw == 0 {
			t.Errorf("C%v: expected direct Stellar Swirl hits from Vesna's Spirit Blades", cons)
		}
	}
}
