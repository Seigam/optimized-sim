package pingmo

import (
	"errors"
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/bennett"
	_ "github.com/genshinsim/gcsim/internal/characters/keqing"
	_ "github.com/genshinsim/gcsim/internal/characters/klee"
	_ "github.com/genshinsim/gcsim/internal/characters/xiangling"
	_ "github.com/genshinsim/gcsim/internal/characters/xingqiu"
	_ "github.com/genshinsim/gcsim/internal/characters/zibai"
	"github.com/genshinsim/gcsim/internal/template/enlightenment"
	_ "github.com/genshinsim/gcsim/internal/weapons/sword/dullblade"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/catalog"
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
	"github.com/genshinsim/gcsim/pkg/modifier"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

const frameLimit = 20000

type testSim struct {
	t      *testing.T
	core   *core.Core
	pingmo *char
	trgs   []*enemy.Enemy
}

// newTestSim builds a core with Pingmo (first, active) plus the given team members and two enemies
// at the same spot (resistance 0). prof, when given, edits Pingmo's profile.
func newTestSim(t *testing.T, cons int, prof func(*info.CharacterProfile), team ...keys.Char) *testSim {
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

	for i, k := range append([]keys.Char{keys.Pingmo}, team...) {
		p := testhelper.DefaultProfile(k, keys.DullBlade)
		if i == 0 {
			p.Base.Cons = cons
			if prof != nil {
				prof(&p)
			}
		}
		if _, err := c.AddChar(p); err != nil {
			t.Fatalf("AddChar %v: %v", k, err)
		}
	}
	c.Player.SetActive(0)
	if err := c.Init(); err != nil {
		t.Fatalf("core.Init: %v", err)
	}
	c.Combat.DefaultTarget = trgs[0].Key()

	p, ok := c.Player.ByIndex(0).Character.(*char)
	if !ok {
		t.Fatalf("first character is not pingmo")
	}
	s := &testSim{t: t, core: c, pingmo: p, trgs: trgs}
	s.advance()
	return s
}

func noCrit(p *info.CharacterProfile) { p.Stats[attributes.CR] = -1 }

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

// settle lets all queued hits land.
func (s *testSim) settle() { s.wait(60) }

func (s *testSim) char(k keys.Char) *character.CharWrapper {
	ch, ok := s.core.Player.ByKey(k)
	if !ok {
		s.t.Fatalf("%v not in team", k)
	}
	return ch
}

// hit emits a damage event as if party member idx had hit the first enemy with an attack of tag.
func (s *testSim) hit(idx int, tag attacks.AttackTag) {
	atk := &info.AttackEvent{Info: info.AttackInfo{ActorIndex: idx, AttackTag: tag, Element: attributes.Pyro, Abil: "test hit"}}
	s.core.Events.Emit(event.OnEnemyDamage, s.trgs[0], atk, 100.0, false)
}

// attack queues a real 1-multiplier attack of party member idx on both enemies.
func (s *testSim) attack(idx int, tag attacks.AttackTag, mult float64) {
	ai := info.AttackInfo{
		ActorIndex: idx,
		Abil:       "test attack",
		AttackTag:  tag,
		ICDTag:     attacks.ICDTagNone,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypeDefault,
		Element:    attributes.Physical,
		Mult:       mult,
	}
	s.core.QueueAttack(ai, combat.NewCircleHitOnTarget(s.core.Combat.Player(), nil, 10), 0, 0)
	s.advance()
}

// hits records every damage event.
type dmgEvent struct {
	target int
	atk    info.AttackEvent
	dmg    float64
}

func (s *testSim) record() *[]dmgEvent {
	var out []dmgEvent
	s.core.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		e := args[0].(*enemy.Enemy)
		atk := args[1].(*info.AttackEvent)
		ti := 0
		if e.Key() == s.trgs[1].Key() {
			ti = 1
		}
		out = append(out, dmgEvent{target: ti, atk: *atk, dmg: args[2].(float64)})
	}, "test-record")
	return &out
}

func count(evts []dmgEvent, f func(dmgEvent) bool) int {
	n := 0
	for _, e := range evts {
		if f(e) {
			n++
		}
	}
	return n
}

func approx(a, b float64) bool { return math.Abs(a-b) < 1e-9 }

// addAtk gives a character flat ATK (a permanent stat mod).
func addAtk(ch *character.CharWrapper, v float64) {
	m := make([]float64, attributes.EndStatType)
	m[attributes.ATK] = v
	ch.AddStatMod(character.StatMod{
		Base:         modifier.NewBase("test-atk", -1),
		AffectedStat: attributes.ATK,
		Amount:       func() []float64 { return m },
	})
}

func TestCatalogBaseStats(t *testing.T) {
	data := catalog.CharacterMap[keys.Pingmo]
	base, err := character.AvatarBaseStat(info.CharacterBase{Key: keys.Pingmo, Level: 90, MaxLevel: 90}, data)
	if err != nil {
		t.Fatal(err)
	}
	if math.Round(base[attributes.BaseHP]) != 12368 {
		t.Errorf("Lv90 HP %v, want 12368", base[attributes.BaseHP])
	}
	if math.Abs(base[attributes.BaseATK]-358.77) > 0.005 || math.Round(base[attributes.BaseATK]) != 359 {
		t.Errorf("Lv90 ATK %v, want 358.77 (359)", base[attributes.BaseATK])
	}
	if math.Round(base[attributes.BaseDEF]) != 811 {
		t.Errorf("Lv90 DEF %v, want 811", base[attributes.BaseDEF])
	}
	if !approx(base[attributes.CD], 0.5+0.384) {
		t.Errorf("Lv90 CRIT DMG %v, want 0.884 (base 50%% + 38.4%%)", base[attributes.CD])
	}
	if !approx(base[attributes.CR], 0.05) {
		t.Errorf("CRIT Rate %v, want 0.05", base[attributes.CR])
	}
	if data.SkillDetails.BurstEnergyCost != 55 {
		t.Errorf("energy cost %v", data.SkillDetails.BurstEnergyCost)
	}

	s := newTestSim(t, 0, nil)
	if s.pingmo.CharZone != info.ZoneLiyue || s.pingmo.Base.Element != attributes.Hydro || s.pingmo.Weapon.Class != info.WeaponClassSpear {
		t.Errorf("zone %v, element %v, weapon class %v", s.pingmo.CharZone, s.pingmo.Base.Element, s.pingmo.Weapon.Class)
	}
	if s.pingmo.EnergyMax != 55 || s.pingmo.Base.Rarity != 5 {
		t.Errorf("energy %v rarity %v", s.pingmo.EnergyMax, s.pingmo.Base.Rarity)
	}
}

func TestRealmEnigmasAndMountainPavilionFromOwnSkill(t *testing.T) {
	s := newTestSim(t, 0, nil)
	evts := s.record()

	if r, _ := s.pingmo.Condition([]string{"realm"}); r != 0 {
		t.Fatalf("realm %v before the skill", r)
	}
	start := s.core.F
	if err := s.core.Player.Exec(action.ActionSkill, keys.Pingmo, nil); err != nil {
		t.Fatal(err)
	}
	if r, _ := s.pingmo.Condition([]string{"realm"}); r != 1 {
		t.Fatalf("realm %v after the skill, want 1 (Creation)", r)
	}
	if s.pingmo.enigmas != 1 {
		t.Fatalf("a new realm should start with 1 Enigma, got %v", s.pingmo.enigmas)
	}
	s.wait(skillHitmark + applicationDelay + 5)

	// the skill hit manifested the first Enigma as Mountain Pavilion
	if s.pingmo.enigmas != 0 {
		t.Fatalf("expected the skill hit to use the Enigma, %v left", s.pingmo.enigmas)
	}
	if !s.pingmo.StatusIsActive(manifestCDKeys[mountainPavilion]) {
		t.Fatalf("expected the Mountain Pavilion cooldown")
	}
	if n := cleansingStacks(s.pingmo.CharWrapper); n != 1 {
		t.Fatalf("expected 1 Cleansing stack, got %v", n)
	}
	apps := count(*evts, func(e dmgEvent) bool { return e.atk.Info.Abil == applicationAbil })
	if apps != 2 { // both enemies
		t.Fatalf("expected the Hydro application on 2 enemies, got %v", apps)
	}
	for _, e := range *evts {
		if e.atk.Info.Abil != applicationAbil {
			continue
		}
		if e.atk.Info.ActorIndex != 0 || e.atk.Info.Element != attributes.Hydro || e.dmg != 0 || e.atk.Info.AttackTag != attacks.AttackTagNone {
			t.Fatalf("application: actor %v element %v dmg %v tag %v", e.atk.Info.ActorIndex, e.atk.Info.Element, e.dmg, e.atk.Info.AttackTag)
		}
	}
	if s.trgs[0].AuraContains(attributes.Hydro) == false {
		t.Fatalf("expected Hydro on the enemy")
	}

	// Enigmas: +1 every 3.2 s, at most 2
	for s.core.F < start+enigmaInterval {
		s.advance()
	}
	if s.pingmo.enigmas != 1 {
		t.Fatalf("expected 1 Enigma after 3.2 s, got %v", s.pingmo.enigmas)
	}
	for s.core.F < start+3*enigmaInterval {
		s.advance()
	}
	if s.pingmo.enigmas != enigmaCap {
		t.Fatalf("expected the Enigma cap %v, got %v", enigmaCap, s.pingmo.enigmas)
	}

	// the realm ends after 20 s and takes the Enigmas with it
	for s.core.F < start+realmDuration {
		s.advance()
	}
	if r, _ := s.pingmo.Condition([]string{"realm"}); r != 0 {
		t.Fatalf("realm %v after 20 s", r)
	}
	if n, _ := s.pingmo.Condition([]string{"enigmas"}); n != 0 || s.pingmo.enigmas != 0 {
		t.Fatalf("enigmas left after the realm: %v", s.pingmo.enigmas)
	}
}

// A Lake Lotus triggered by a Pyro character's Normal Attack is Pingmo's own Hydro attack; the
// triggering Normal Attack stays Pyro and keeps its actor.
func TestLakeLotusIsPingmosAttack(t *testing.T) {
	s := newTestSim(t, 0, nil, keys.Klee)
	klee := s.char(keys.Klee)
	s.do(action.ActionSkill, keys.Pingmo)
	s.wait(3 * enigmaInterval) // 2 Enigmas
	if s.pingmo.enigmas != 2 {
		t.Fatalf("expected 2 Enigmas, got %v", s.pingmo.enigmas)
	}
	s.do(action.ActionSwap, keys.Klee)
	evts := s.record()
	s.do(action.ActionAttack, keys.Klee)
	s.wait(90)

	if s.pingmo.enigmas != 1 || !s.pingmo.StatusIsActive(manifestCDKeys[lakeLotus]) {
		t.Fatalf("expected one Lake Lotus (enigmas %v)", s.pingmo.enigmas)
	}
	kleeNA, apps := 0, 0
	for _, e := range *evts {
		switch {
		case e.atk.Info.ActorIndex == klee.Index() && e.atk.Info.AttackTag == attacks.AttackTagNormal:
			kleeNA++
			if e.atk.Info.Element != attributes.Pyro {
				t.Errorf("Klee's Normal Attack became %v", e.atk.Info.Element)
			}
		case e.atk.Info.Abil == applicationAbil:
			apps++
			if e.atk.Info.ActorIndex != s.pingmo.Index() || e.atk.Info.Element != attributes.Hydro {
				t.Errorf("Lake Lotus application: actor %v element %v", e.atk.Info.ActorIndex, e.atk.Info.Element)
			}
		}
	}
	if kleeNA == 0 || apps == 0 {
		t.Fatalf("expected Klee's Normal Attack (%v) and Pingmo's Hydro application (%v)", kleeNA, apps)
	}

	// in Epiphany the same trigger deals Pingmo's Type 1 Vista DMG (Elemental Burst DMG)
	s.do(action.ActionSwap, keys.Pingmo)
	s.core.Flags.IgnoreBurstEnergy = true
	s.do(action.ActionBurst, keys.Pingmo)
	s.settle()
	for s.pingmo.StatusIsActive(manifestCDKeys[lakeLotus]) || s.pingmo.enigmas == 0 {
		s.advance()
	}
	s.do(action.ActionSwap, keys.Klee)
	*evts = (*evts)[:0]
	s.do(action.ActionAttack, keys.Klee)
	s.wait(90)
	vistas := 0
	for _, e := range *evts {
		if e.atk.Info.Abil != vistaAbils[lakeLotus] {
			continue
		}
		vistas++
		if e.atk.Info.ActorIndex != s.pingmo.Index() || e.atk.Info.Element != attributes.Hydro ||
			e.atk.Info.AttackTag != attacks.AttackTagElementalBurst || e.dmg <= 0 {
			t.Errorf("Type 1 Vista: actor %v element %v tag %v dmg %v", e.atk.Info.ActorIndex, e.atk.Info.Element, e.atk.Info.AttackTag, e.dmg)
		}
	}
	if vistas == 0 {
		t.Fatalf("expected a Type 1 Vista from Klee's Normal Attack in Epiphany")
	}
}

func TestManifestTriggersAndCooldownsWithA1(t *testing.T) {
	cases := []struct {
		team  []keys.Char
		a1    int
		label string
	}{
		{[]keys.Char{keys.Bennett, keys.Klee}, 0, "no Liyue"},
		{[]keys.Char{keys.Xiangling, keys.Bennett}, 1, "1 Liyue"},
		{[]keys.Char{keys.Zibai, keys.Bennett}, 1, "Zibai"},
		{[]keys.Char{keys.Xiangling, keys.Xingqiu, keys.Keqing}, 2, "3 Liyue (cap 2)"},
	}
	for _, tc := range cases {
		s := newTestSim(t, 0, nil, tc.team...)
		if s.pingmo.a1Stacks != tc.a1 {
			t.Fatalf("%v: A1 stacks %v, want %v", tc.label, s.pingmo.a1Stacks, tc.a1)
		}
		red := 24 * tc.a1
		if s.pingmo.enigmaInterval() != 192-red || s.pingmo.zitherInterval() != 204-red ||
			s.pingmo.manifestCD(lakeLotus) != 180-red || s.pingmo.manifestCD(mountainPavilion) != 240-red {
			t.Fatalf("%v: intervals %v/%v, cds %v/%v", tc.label, s.pingmo.enigmaInterval(), s.pingmo.zitherInterval(),
				s.pingmo.manifestCD(lakeLotus), s.pingmo.manifestCD(mountainPavilion))
		}

		// realm without Enigmas: nothing manifests
		s.pingmo.openRealm("test")
		s.pingmo.enigmas = 0
		s.hit(0, attacks.AttackTagNormal)
		if s.pingmo.lastManifest[lakeLotus] >= 0 {
			t.Fatalf("%v: manifested without an Enigma", tc.label)
		}

		s.pingmo.enigmas = 2
		// an off-field member's Normal Attack is not a Lake Lotus trigger
		s.hit(1, attacks.AttackTagNormal)
		if s.pingmo.enigmas != 2 {
			t.Fatalf("%v: off-field Normal Attack manifested", tc.label)
		}
		// Pingmo's own Vista / application never triggers
		s.core.Events.Emit(event.OnEnemyDamage, s.trgs[0], &info.AttackEvent{Info: info.AttackInfo{
			ActorIndex: 0, AttackTag: attacks.AttackTagElementalBurst, Abil: vistaAbils[zithersong]}}, 1.0, false)
		if s.pingmo.enigmas != 2 {
			t.Fatalf("%v: Pingmo's Vista triggered Mountain Pavilion", tc.label)
		}
		// Lake Lotus: active character's Normal Attack
		s.hit(0, attacks.AttackTagNormal)
		if s.pingmo.enigmas != 1 || s.pingmo.lastManifest[lakeLotus] != s.core.F {
			t.Fatalf("%v: expected Lake Lotus", tc.label)
		}
		// Mountain Pavilion: off-field member's skill hit, same frame (different cooldown)
		s.hit(1, attacks.AttackTagElementalArt)
		if s.pingmo.enigmas != 0 || s.pingmo.lastManifest[mountainPavilion] != s.core.F {
			t.Fatalf("%v: expected Mountain Pavilion", tc.label)
		}
		// cooldowns: Lake Lotus becomes available after its (A1-reduced) cooldown (a gcsim status is active
		// through its expiry frame: the trigger works again on frame CD+1)
		f0 := s.core.F
		s.pingmo.enigmas = 2
		s.pingmo.realmExpiry = s.core.F + realmDuration
		for s.core.F < f0+s.pingmo.manifestCD(lakeLotus) {
			s.advance()
			s.hit(0, attacks.AttackTagNormal)
		}
		if s.pingmo.lastManifest[lakeLotus] != f0 {
			t.Fatalf("%v: Lake Lotus manifested during its cooldown", tc.label)
		}
		s.advance()
		s.hit(0, attacks.AttackTagExtra)
		if s.pingmo.lastManifest[lakeLotus] != s.core.F || s.core.F-f0 != s.pingmo.manifestCD(lakeLotus)+1 {
			t.Fatalf("%v: Lake Lotus after %v frames (enigmas %v), want %v", tc.label, s.core.F-f0, s.pingmo.enigmas, s.pingmo.manifestCD(lakeLotus)+1)
		}
		for s.core.F < f0+s.pingmo.manifestCD(mountainPavilion) {
			s.advance()
			s.hit(1, attacks.AttackTagElementalBurst)
		}
		if s.pingmo.lastManifest[mountainPavilion] != f0 {
			t.Fatalf("%v: Mountain Pavilion manifested during its cooldown", tc.label)
		}
		s.advance()
		s.hit(1, attacks.AttackTagElementalBurst)
		if s.pingmo.lastManifest[mountainPavilion] != s.core.F {
			t.Fatalf("%v: Mountain Pavilion not available after its cooldown", tc.label)
		}
	}
}

func TestCleansingConsumptionOnAndOffField(t *testing.T) {
	s := newTestSim(t, 0, nil, keys.Xingqiu)
	evts := s.record()
	xq := s.char(keys.Xingqiu)
	lvl := s.pingmo.TalentLvlSkill()

	s.pingmo.gainCleansing(4, "test")
	if n := cleansingStacks(s.pingmo.CharWrapper); n != 4 {
		t.Fatalf("Pingmo stacks %v, want 4", n)
	}
	if n := cleansingStacks(xq); n != 0 {
		t.Fatalf("C0: a non-Enlightened member got %v stacks", n)
	}
	onAmt := cleansingOnField[lvl] * min(s.pingmo.TotalAtk(), cleansingAtkCap)
	offAmt := cleansingOffField[lvl] * min(s.pingmo.TotalAtk(), cleansingAtkCap)

	testHits := func() []dmgEvent {
		var out []dmgEvent
		for _, e := range *evts {
			if e.atk.Info.Abil == "test attack" {
				out = append(out, e)
			}
		}
		*evts = (*evts)[:0]
		return out
	}

	// the active character's Normal Attack hitting 2 enemies: 1 stack per enemy, both boosted
	s.attack(0, attacks.AttackTagNormal, 1)
	hits := testHits()
	if len(hits) != 2 || !approx(hits[0].atk.Info.FlatDmg, onAmt) || !approx(hits[1].atk.Info.FlatDmg, onAmt) {
		t.Fatalf("on-field NA: %v hits, flat %v / %v, want %v", len(hits), hits[0].atk.Info.FlatDmg, hits[len(hits)-1].atk.Info.FlatDmg, onAmt)
	}
	if n := cleansingStacks(s.pingmo.CharWrapper); n != 2 {
		t.Fatalf("expected 2 stacks left, got %v", n)
	}
	// the active character's burst hit and a hit without DMG consume nothing
	s.attack(0, attacks.AttackTagElementalBurst, 1)
	s.attack(0, attacks.AttackTagNormal, 0)
	for _, h := range testHits() {
		if h.atk.Info.FlatDmg != 0 {
			t.Fatalf("unexpected flat DMG %v on %v", h.atk.Info.FlatDmg, h.atk.Info.AttackTag)
		}
	}
	if n := cleansingStacks(s.pingmo.CharWrapper); n != 2 {
		t.Fatalf("expected 2 stacks left, got %v", n)
	}

	// off-field: Pingmo's burst-tagged hit (e.g. a Vista) consumes with the off-field percentage; an
	// off-field Normal Attack does not
	s.do(action.ActionSwap, keys.Xingqiu)
	s.attack(0, attacks.AttackTagNormal, 1)
	if hits := testHits(); hits[0].atk.Info.FlatDmg != 0 || cleansingStacks(s.pingmo.CharWrapper) != 2 {
		t.Fatalf("off-field NA consumed Cleansing")
	}
	s.attack(0, attacks.AttackTagElementalBurst, 1)
	hits = testHits()
	if len(hits) != 2 || !approx(hits[0].atk.Info.FlatDmg, offAmt) || !approx(hits[1].atk.Info.FlatDmg, offAmt) {
		t.Fatalf("off-field burst: flat %v, want %v", hits[0].atk.Info.FlatDmg, offAmt)
	}
	if n := cleansingStacks(s.pingmo.CharWrapper); n != 0 {
		t.Fatalf("expected 0 stacks, got %v", n)
	}
	s.attack(0, attacks.AttackTagElementalArt, 1)
	if hits := testHits(); hits[0].atk.Info.FlatDmg != 0 {
		t.Fatalf("consumed without stacks")
	}

	// 3 stacks, 2 enemies, two hits: 2 + 1 (the last enemy of the second hit gets nothing)
	s.pingmo.gainCleansing(3, "test")
	s.attack(0, attacks.AttackTagElementalArt, 1)
	s.attack(0, attacks.AttackTagElementalArt, 1)
	boosted := count(testHits(), func(e dmgEvent) bool { return e.atk.Info.FlatDmg > 0 })
	if boosted != 3 {
		t.Fatalf("expected 3 boosted enemy hits from 3 stacks, got %v", boosted)
	}

	// stacks cap at 5 and expire after 20 s (the tag is cleared too)
	s.pingmo.gainCleansing(9, "test")
	if n := cleansingStacks(s.pingmo.CharWrapper); n != cleansingMaxStacks {
		t.Fatalf("expected the cap of 5, got %v", n)
	}
	s.wait(cleansingDuration + 1)
	if n := cleansingStacks(s.pingmo.CharWrapper); n != 0 || s.pingmo.Tags[cleansingKey] != 0 {
		t.Fatalf("expected the stacks to expire (stacks %v, tag %v)", n, s.pingmo.Tags[cleansingKey])
	}
}

func TestCleansingAtkCapC1C2(t *testing.T) {
	for _, tc := range []struct {
		cons int
		cap  float64
		mult float64
	}{{0, 2500, 1}, {1, 3000, 1}, {2, 3000, 1.5}} {
		s := newTestSim(t, tc.cons, nil)
		lvl := s.pingmo.TalentLvlSkill()
		low := s.pingmo.TotalAtk()
		if got, want := s.pingmo.cleansingAmount(true), cleansingOnField[lvl]*low*tc.mult; !approx(got, want) {
			t.Errorf("C%v below the cap: on-field %v, want %v", tc.cons, got, want)
		}
		addAtk(s.pingmo.CharWrapper, 5000)
		if got, want := s.pingmo.cleansingAmount(true), cleansingOnField[lvl]*tc.cap*tc.mult; !approx(got, want) {
			t.Errorf("C%v capped: on-field %v, want %v", tc.cons, got, want)
		}
		if got, want := s.pingmo.cleansingAmount(false), cleansingOffField[lvl]*tc.cap*tc.mult; !approx(got, want) {
			t.Errorf("C%v capped: off-field %v, want %v", tc.cons, got, want)
		}
	}
}

func TestBurstEpiphanyAndZithersongCadence(t *testing.T) {
	for _, tc := range []struct {
		team []keys.Char
		want int
	}{
		{nil, 5}, // 3.4 s: 3.4, 6.8, 10.2, 13.6, 17.0
		{[]keys.Char{keys.Xiangling, keys.Xingqiu}, 7}, // A1 x2, 2.6 s: 2.6 ... 18.2
	} {
		s := newTestSim(t, 0, nil, tc.team...)
		s.core.Flags.IgnoreBurstEnergy = true
		evts := s.record()
		start := s.core.F
		if err := s.core.Player.Exec(action.ActionBurst, keys.Pingmo, nil); err != nil {
			t.Fatal(err)
		}
		if r, _ := s.pingmo.Condition([]string{"realm"}); r != 2 {
			t.Fatalf("realm %v after the burst, want 2 (Epiphany)", r)
		}
		if n := cleansingStacks(s.pingmo.CharWrapper); n != burstCleansing {
			t.Fatalf("expected %v Cleansing from the burst, got %v", burstCleansing, n)
		}
		for s.core.F < start+epiphanyDuration+vistaDelay+5 {
			s.advance()
		}
		var frames []int
		for _, e := range *evts {
			if e.target == 0 && e.atk.Info.Abil == vistaAbils[zithersong] {
				frames = append(frames, e.atk.SourceFrame-start)
			}
		}
		if len(frames) != tc.want {
			t.Fatalf("team %v: %v Arbored Zithersongs (%v), want %v", tc.team, len(frames), frames, tc.want)
		}
		for i, f := range frames {
			if f != (i+1)*s.pingmo.zitherInterval() {
				t.Fatalf("Zithersong %v manifested at +%v, want +%v", i, f, (i+1)*s.pingmo.zitherInterval())
			}
		}
		if r, _ := s.pingmo.Condition([]string{"realm"}); r != 0 {
			t.Fatalf("realm %v after 20 s", r)
		}
	}
}

func TestBurstUpgradesCreationAndSkillKeepsEpiphany(t *testing.T) {
	s := newTestSim(t, 0, nil)
	s.core.Flags.IgnoreBurstEnergy = true
	s.do(action.ActionSkill, keys.Pingmo)
	src := s.pingmo.realmSrc
	s.wait(2 * enigmaInterval)
	enigmas := s.pingmo.enigmas
	if enigmas == 0 {
		t.Fatalf("expected an Enigma before the burst")
	}
	if err := s.core.Player.Exec(action.ActionBurst, keys.Pingmo, nil); err != nil {
		t.Fatal(err)
	}
	burstF := s.core.F
	if s.pingmo.realmSrc != src || s.pingmo.enigmas != enigmas {
		t.Fatalf("the burst should upgrade the realm (src %v -> %v, enigmas %v -> %v)", src, s.pingmo.realmSrc, enigmas, s.pingmo.enigmas)
	}
	if s.pingmo.realmExpiry != burstF+realmDuration || s.pingmo.epiphanyExpiry != burstF+epiphanyDuration {
		t.Fatalf("expected the realm refreshed to 20 s")
	}
	for s.pingmo.Cooldown(action.ActionSkill) > 0 {
		s.advance()
	}
	s.do(action.ActionSkill, keys.Pingmo)
	skillF := s.core.F
	if s.pingmo.epiphanyExpiry != burstF+epiphanyDuration {
		t.Fatalf("the skill must not extend Epiphany")
	}
	for s.core.F < burstF+epiphanyDuration {
		s.advance()
	}
	if r, _ := s.pingmo.Condition([]string{"realm"}); r != 1 {
		t.Fatalf("expected the realm back in Creation after Epiphany, got %v", r)
	}
	if s.pingmo.realmExpiry <= skillF+realmDuration-60 {
		t.Fatalf("expected the skill to refresh the realm")
	}
}

func TestA4PreservedPanorama(t *testing.T) {
	s := newTestSim(t, 0, nil, keys.Xiangling, keys.Bennett)
	bonusOf := func(ch *character.CharWrapper, ele attributes.Element) float64 {
		ae := &info.AttackEvent{Info: info.AttackInfo{ActorIndex: ch.Index(), Element: ele}}
		ch.ApplyAttackMods(ae, s.trgs[0])
		return ae.Snapshot.Stats[attributes.EleToDmgP(ele)]
	}
	want := func() float64 { return min(s.pingmo.TotalAtk()/100*0.016, 0.4) }

	s.pingmo.openRealm("test")
	s.pingmo.epiphanyExpiry = s.core.F + epiphanyDuration
	f0 := s.core.F
	s.pingmo.manifest(lakeLotus)
	s.wait(100)
	s.pingmo.manifest(mountainPavilion)
	if s.pingmo.StatusIsActive(panoramaKey) {
		t.Fatalf("Preserved Panorama with 2 sceneries")
	}
	s.wait(100)
	s.pingmo.manifest(zithersong)
	if !s.pingmo.StatusIsActive(panoramaKey) {
		t.Fatalf("expected Preserved Panorama with all 3 sceneries within 6 s")
	}
	for _, ch := range s.core.Player.Chars() {
		for _, ele := range []attributes.Element{attributes.Pyro, attributes.Hydro, attributes.Electro} {
			if got := bonusOf(ch, ele); !approx(got, want()) {
				t.Fatalf("%v %v bonus %v, want %v", ch.Base.Key, ele, got, want())
			}
		}
		if got := bonusOf(ch, attributes.Physical); got != 0 {
			t.Fatalf("Physical got %v", got)
		}
	}
	// cap 40%
	addAtk(s.pingmo.CharWrapper, 5000)
	if got := bonusOf(s.char(keys.Bennett), attributes.Pyro); !approx(got, 0.4) {
		t.Fatalf("expected the 40%% cap, got %v", got)
	}

	// Lake Lotus is now 361 frames old: a Zithersong alone is not enough, a Lake Lotus is
	s.pingmo.DeleteStatus(panoramaKey)
	for s.core.F < f0+361 {
		s.advance()
	}
	s.pingmo.manifest(zithersong)
	if s.pingmo.StatusIsActive(panoramaKey) {
		t.Fatalf("Preserved Panorama with Lake Lotus 6.02 s ago")
	}
	s.pingmo.manifest(lakeLotus)
	if !s.pingmo.StatusIsActive(panoramaKey) {
		t.Fatalf("expected Preserved Panorama")
	}
	s.wait(panoramaDuration + 1)
	if s.pingmo.StatusIsActive(panoramaKey) || bonusOf(s.char(keys.Bennett), attributes.Pyro) != 0 {
		t.Fatalf("expected Preserved Panorama to end after 10 s")
	}

	// the burst grants it and counts as all 3 sceneries
	s.core.Flags.IgnoreBurstEnergy = true
	if err := s.core.Player.Exec(action.ActionBurst, keys.Pingmo, nil); err != nil {
		t.Fatal(err)
	}
	if s.pingmo.StatusDuration(panoramaKey) != panoramaDuration {
		t.Fatalf("expected 10 s of Preserved Panorama from the burst")
	}
	for _, f := range s.pingmo.lastManifest {
		if f != s.core.F {
			t.Fatalf("the burst should count as all 3 sceneries")
		}
	}
}

func TestAccordSharing(t *testing.T) {
	// Pingmo alone gives the party Accord; C0 shares only with other Enlightened members
	s := newTestSim(t, 0, nil, keys.Xiangling, keys.Bennett)
	xl, ben := s.char(keys.Xiangling), s.char(keys.Bennett)
	if !enlightenment.PartyHasAccord(s.core) || !enlightenment.HasAccord(s.core, s.pingmo.CharWrapper) || enlightenment.HasAccord(s.core, xl) {
		t.Fatalf("accord: party %v, pingmo %v, xiangling %v", enlightenment.PartyHasAccord(s.core),
			enlightenment.HasAccord(s.core, s.pingmo.CharWrapper), enlightenment.HasAccord(s.core, xl))
	}
	s.pingmo.gainCleansing(2, "test")
	if cleansingStacks(s.pingmo.CharWrapper) != 2 || cleansingStacks(xl) != 0 || cleansingStacks(ben) != 0 {
		t.Fatalf("C0 stacks: %v %v %v", cleansingStacks(s.pingmo.CharWrapper), cleansingStacks(xl), cleansingStacks(ben))
	}

	// another Enlightened member (Keqing, Radiant Yang; live kit) gets the same number
	s = newTestSim(t, 0, nil, keys.Keqing, keys.Bennett)
	kq, ben := s.char(keys.Keqing), s.char(keys.Bennett)
	if !enlightenment.HasAccord(s.core, kq) || enlightenment.HasAccord(s.core, ben) {
		t.Fatalf("accord: keqing %v, bennett %v", enlightenment.HasAccord(s.core, kq), enlightenment.HasAccord(s.core, ben))
	}
	s.pingmo.gainCleansing(2, "test")
	s.pingmo.gainCleansing(2, "test")
	if cleansingStacks(s.pingmo.CharWrapper) != 4 || cleansingStacks(kq) != 4 || cleansingStacks(ben) != 0 {
		t.Fatalf("Enlightened Keqing: %v %v %v", cleansingStacks(s.pingmo.CharWrapper), cleansingStacks(kq), cleansingStacks(ben))
	}

	// C2: every other member gains the same number
	s = newTestSim(t, 2, nil, keys.Xiangling, keys.Bennett)
	s.pingmo.gainCleansing(2, "test")
	s.pingmo.gainCleansing(4, "test")
	for _, ch := range s.core.Player.Chars() {
		if n := cleansingStacks(ch); n != cleansingMaxStacks {
			t.Fatalf("C2: %v has %v stacks, want 5", ch.Base.Key, n)
		}
	}
	// a teammate's own stacks: off-field skill hit consumes Xiangling's, not Pingmo's
	xlIdx := s.char(keys.Xiangling).Index()
	s.attack(xlIdx, attacks.AttackTagElementalArt, 1)
	if cleansingStacks(s.char(keys.Xiangling)) != 3 || cleansingStacks(s.pingmo.CharWrapper) != 5 {
		t.Fatalf("expected Xiangling's own stacks consumed: xl %v pingmo %v", cleansingStacks(s.char(keys.Xiangling)), cleansingStacks(s.pingmo.CharWrapper))
	}
}

func TestGrandAccord(t *testing.T) {
	s := newTestSim(t, 0, nil, keys.Xiangling)
	xl := s.char(keys.Xiangling)
	if lvl := enlightenment.ContractLevel(s.core); lvl != 1 {
		t.Fatalf("contract level %v, want 1 (Accord)", lvl)
	}
	atk0, xlAtk0 := s.pingmo.TotalAtk(), xl.TotalAtk()
	base := s.pingmo.Stat(attributes.BaseATK)

	f0 := s.core.F
	s.do(action.ActionSkill, keys.Pingmo)
	if !enlightenment.GrandAccordActive(s.core) || enlightenment.ContractLevel(s.core) != 2 {
		t.Fatalf("expected Grand Accord from Pingmo's skill alone")
	}
	if d := s.core.Status.Duration(enlightenment.GrandAccordKey); d != enlightenment.GrandAccordDuration-(s.core.F-f0) {
		t.Fatalf("Grand Accord duration %v", d)
	}
	if got := s.pingmo.TotalAtk() - atk0; !approx(got, 0.3*base) {
		t.Fatalf("Pingmo ATK +%v, want +%v (30%%)", got, 0.3*base)
	}
	if xl.TotalAtk() != xlAtk0 {
		t.Fatalf("a non-Enlightened member got Pingmo's Grand Accord ATK")
	}

	// the next skill (15 s) is inside the 18 s cooldown: no refresh
	s.do(action.ActionSkill, keys.Pingmo)
	if d := s.core.Status.Duration(enlightenment.GrandAccordKey); d != enlightenment.GrandAccordDuration-(s.core.F-f0) {
		t.Fatalf("Grand Accord refreshed during its cooldown (%v left)", d)
	}
	// after 18 s the burst refreshes it
	for s.core.F < f0+enlightenment.GrandAccordCD {
		s.advance()
	}
	s.core.Flags.IgnoreBurstEnergy = true
	if err := s.core.Player.Exec(action.ActionBurst, keys.Pingmo, nil); err != nil {
		t.Fatal(err)
	}
	if d := s.core.Status.Duration(enlightenment.GrandAccordKey); d != enlightenment.GrandAccordDuration {
		t.Fatalf("expected Grand Accord refreshed by the burst, %v left", d)
	}
	s.wait(enlightenment.GrandAccordDuration)
	if enlightenment.GrandAccordActive(s.core) || enlightenment.ContractLevel(s.core) != 1 {
		t.Fatalf("expected Grand Accord to end after 30 s")
	}
	if !approx(s.pingmo.TotalAtk(), atk0) {
		t.Fatalf("ATK %v after Grand Accord, want %v", s.pingmo.TotalAtk(), atk0)
	}
	// (a party without an Enlightened member, contract level 0: internal/template/enlightenment tests)

	// an Enlightened member (Keqing, live kit) gets Pingmo's Grand Accord ATK too
	s = newTestSim(t, 0, nil, keys.Keqing)
	kq := s.char(keys.Keqing)
	kqAtk0, kqBase := kq.TotalAtk(), kq.Stat(attributes.BaseATK)
	s.do(action.ActionSkill, keys.Pingmo)
	if got := kq.TotalAtk() - kqAtk0; !approx(got, 0.3*kqBase) {
		t.Fatalf("Keqing ATK +%v under Grand Accord, want +%v (30%%)", got, 0.3*kqBase)
	}
}

func TestC4DefShred(t *testing.T) {
	for _, cons := range []int{3, 4} {
		s := newTestSim(t, cons, nil)
		s.do(action.ActionSkill, keys.Pingmo) // the skill hit manifests Mountain Pavilion
		s.wait(skillHitmark + applicationDelay)
		for _, e := range s.trgs {
			if e.DefModIsActive(c4Key) != (cons >= 4) {
				t.Fatalf("C%v: DEF shred active %v", cons, e.DefModIsActive(c4Key))
			}
		}
		if cons < 4 {
			continue
		}
		s.wait(c4Duration)
		if s.trgs[0].DefModIsActive(c4Key) {
			t.Fatalf("expected the DEF shred to end after 6 s")
		}
	}
}

func TestC6(t *testing.T) {
	s := newTestSim(t, 6, nil, keys.Xiangling)
	xl := s.char(keys.Xiangling)

	// CRIT DMG +100% for 3 s after gaining Cleansing (C2: Xiangling gains too)
	cd0, xlCD0 := s.pingmo.Stat(attributes.CD), xl.Stat(attributes.CD)
	s.pingmo.gainCleansing(1, "test")
	if !approx(s.pingmo.Stat(attributes.CD)-cd0, 1) || !approx(xl.Stat(attributes.CD)-xlCD0, 1) {
		t.Fatalf("expected CRIT DMG +100%%: %v / %v", s.pingmo.Stat(attributes.CD)-cd0, xl.Stat(attributes.CD)-xlCD0)
	}
	s.wait(c6CritDuration + 1)
	if !approx(s.pingmo.Stat(attributes.CD), cd0) {
		t.Fatalf("expected the CRIT DMG bonus to end after 3 s")
	}

	// burst: Hydro infusion; the Normal Attack bonus lasts 7 hits (per enemy hit), then both end
	s.core.Flags.IgnoreBurstEnergy = true
	s.do(action.ActionBurst, keys.Pingmo)
	if !s.core.Player.WeaponInfuseIsActive(s.pingmo.Index(), c6InfusionKey) || s.pingmo.c6Hits != c6Hits {
		t.Fatalf("expected the C6 infusion and 7 hits")
	}
	atk := s.pingmo.TotalAtk()
	evts := s.record()
	for range 5 {
		s.do(action.ActionAttack, keys.Pingmo)
	}
	s.settle()
	hydro, boosted := 0, 0
	for _, e := range *evts {
		if e.atk.Info.ActorIndex != s.pingmo.Index() || e.atk.Info.AttackTag != attacks.AttackTagNormal {
			continue
		}
		if e.atk.Info.Element == attributes.Hydro {
			hydro++
		}
		if e.atk.Info.FlatDmg >= c6FlatAtk*atk-1e-6 {
			boosted++
		}
	}
	// N1, N2, N3-1 hit both enemies (6), N3-2 hits the 7th; N3-2 was already Hydro on both
	if boosted != c6Hits || hydro != 8 {
		t.Fatalf("expected 7 boosted and 8 Hydro Normal Attack hits, got %v and %v", boosted, hydro)
	}
	if s.core.Player.WeaponInfuseIsActive(s.pingmo.Index(), c6InfusionKey) && s.core.Player.Infused(s.pingmo.Index(), attacks.AttackTagNormal) != attributes.NoElement {
		t.Fatalf("expected the infusion to end with the 7th hit")
	}
	if n, _ := s.pingmo.Condition([]string{"c6-hits"}); n != 0 {
		t.Fatalf("c6-hits %v", n)
	}
}

// Hand check of one Type 3 Vista and one Cleansing-boosted Normal Attack hit against the formula:
// DMG = (mult x ATK + flat) x (1 + DMG bonus) x DEF mult x RES mult (no crit). Pingmo Lv90, enemy
// Lv100 with 0 RES: DEF mult = 190 / (190 + 200).
func TestHandCheckVistaAndCleansingHit(t *testing.T) {
	s := newTestSim(t, 0, noCrit)
	s.core.Flags.IgnoreBurstEnergy = true
	evts := s.record()
	base := s.pingmo.Stat(attributes.BaseATK)
	if err := s.core.Player.Exec(action.ActionBurst, keys.Pingmo, nil); err != nil {
		t.Fatal(err)
	}
	// Grand Accord +30% ATK, Preserved Panorama (A4) up from the burst on
	atk := base * 1.3
	defMult := 190.0 / 390.0
	lvlQ, lvlE, lvlA := s.pingmo.TalentLvlBurst(), s.pingmo.TalentLvlSkill(), s.pingmo.TalentLvlAttack()
	a4 := min(atk/100*0.016, 0.4)
	for s.core.F < 300 {
		s.advance()
	}
	var vista *dmgEvent
	for i, e := range *evts {
		if e.atk.Info.Abil == vistaAbils[zithersong] && e.target == 0 {
			vista = &(*evts)[i]
			break
		}
	}
	if vista == nil {
		t.Fatalf("no Zithersong Vista")
	}
	want := vistaPingmo[lvlQ] * atk * (1 + a4) * defMult
	if math.Abs(vista.dmg-want) > 1e-6 {
		t.Fatalf("Type 3 Vista DMG %v, want %v (1.54 x %.2f ATK x (1 + %.4f) x %.4f)", vista.dmg, want, atk, a4, defMult)
	}
	t.Logf("Type 3 Vista: %.4f = %v x %.4f x (1 + %.6f) x %.6f", vista.dmg, vistaPingmo[lvlQ], atk, a4, defMult)

	// a Cleansing-boosted N1 (Physical: Preserved Panorama does not apply)
	*evts = (*evts)[:0]
	s.do(action.ActionAttack, keys.Pingmo)
	s.settle()
	var na *dmgEvent
	for i, e := range *evts {
		if e.atk.Info.AttackTag == attacks.AttackTagNormal && e.target == 0 {
			na = &(*evts)[i]
			break
		}
	}
	if na == nil {
		t.Fatalf("no Normal Attack hit")
	}
	flat := cleansingOnField[lvlE] * min(atk, cleansingAtkCap)
	want = (attack[0][0][lvlA]*atk + flat) * defMult
	if math.Abs(na.dmg-want) > 1e-6 {
		t.Fatalf("Cleansing N1 DMG %v, want %v", na.dmg, want)
	}
	t.Logf("Cleansing N1: %.4f = (%v x %.4f + %v x %.4f) x %.6f", na.dmg, attack[0][0][lvlA], atk, cleansingOnField[lvlE], min(atk, cleansingAtkCap), defMult)
}

// Runs a team for 90 s of game time at C0 and C6 to make sure nothing panics and that Vistas,
// Hydro applications and Cleansing all happen.
func TestFullRotationNoPanic(t *testing.T) {
	for _, cons := range []int{0, 6} {
		s := newTestSim(t, cons, nil, keys.Xiangling, keys.Xingqiu, keys.Bennett)
		s.core.Flags.IgnoreBurstEnergy = true
		evts := s.record()
		for s.core.F < 90*60 {
			s.do(action.ActionSwap, keys.Bennett)
			s.do(action.ActionSkill, keys.Bennett)
			s.do(action.ActionSwap, keys.Pingmo)
			s.do(action.ActionBurst, keys.Pingmo)
			s.do(action.ActionSkill, keys.Pingmo)
			s.do(action.ActionSwap, keys.Xingqiu)
			s.do(action.ActionBurst, keys.Xingqiu)
			s.do(action.ActionSkill, keys.Xingqiu)
			s.do(action.ActionSwap, keys.Xiangling)
			s.do(action.ActionBurst, keys.Xiangling)
			s.do(action.ActionSkill, keys.Xiangling)
			for range 3 {
				s.do(action.ActionAttack, keys.Xiangling)
			}
			s.do(action.ActionSwap, keys.Pingmo)
			for range 5 {
				s.do(action.ActionAttack, keys.Pingmo)
			}
			s.do(action.ActionCharge, keys.Pingmo)
		}
		s.settle()
		vistas := count(*evts, func(e dmgEvent) bool {
			return e.atk.Info.ActorIndex == s.pingmo.Index() && e.atk.Info.AttackTag == attacks.AttackTagElementalBurst && e.atk.Info.Abil != "Threefold Heart-Strings"
		})
		apps := count(*evts, func(e dmgEvent) bool { return e.atk.Info.Abil == applicationAbil })
		boosted := count(*evts, func(e dmgEvent) bool { return e.atk.Info.FlatDmg > 0 })
		if vistas == 0 || boosted == 0 {
			t.Errorf("C%v: vistas %v, applications %v, cleansing-boosted hits %v", cons, vistas, apps, boosted)
		}
		t.Logf("C%v: vistas %v, applications %v, boosted hits %v", cons, vistas, apps, boosted)
	}
}

// Attack data (the user's table, 2026-12-14): the skill hit and the burst hit are 1U Hydro without
// ICD and each generate 5 Hydro particles (separate 12 s cooldowns, so a skill does not block the
// burst's particles); the Enigma application and the Vistas are 1U in the shared
// Pingmo_GadgetAttack ICD (1 application per 1.5 s); the Charged Attack uses the polearm group.
func TestAttackData(t *testing.T) {
	s := newTestSim(t, 0, nil)
	s.core.Flags.IgnoreBurstEnergy = true
	var particles []character.Particle
	s.core.Events.Subscribe(event.OnParticleReceived, func(args ...any) {
		particles = append(particles, args[0].(character.Particle))
	}, "test-particles")
	applied := map[string]info.AttackInfo{}
	s.core.Events.Subscribe(event.OnApplyAttack, func(args ...any) {
		atk := args[0].(*info.AttackEvent)
		if atk.Info.ActorIndex == s.pingmo.Index() {
			applied[atk.Info.Abil] = atk.Info
		}
	}, "test-apply")
	evts := s.record()

	s.do(action.ActionSkill, keys.Pingmo)
	s.wait(skillHitmark + s.pingmo.ParticleDelay + 10)
	if len(particles) != 1 || particles[0].Num != skillParticles || particles[0].Ele != attributes.Hydro {
		t.Fatalf("skill: expected one drop of %v Hydro particles, got %+v", skillParticles, particles)
	}
	if n := count(*evts, func(e dmgEvent) bool { return e.atk.Info.Abil == "Sanctifying Strains" }); n != 2 {
		t.Fatalf("expected the skill to hit both enemies, got %v", n)
	}
	skill := applied["Sanctifying Strains"]
	if skill.ICDTag != attacks.ICDTagNone || skill.Durability != 25 {
		t.Errorf("skill: ICD tag %v durability %v, want none / 25", skill.ICDTag, skill.Durability)
	}
	app := applied[applicationAbil]
	if app.ICDTag != attacks.ICDTagPingmoGadgetAttack || app.ICDGroup != attacks.ICDGroupPingmoGadgetAttack || app.Durability != 25 {
		t.Errorf("application: ICD %v / %v durability %v", app.ICDTag, app.ICDGroup, app.Durability)
	}

	// the burst right after the skill still generates its own 5 particles
	particles = particles[:0]
	s.do(action.ActionBurst, keys.Pingmo)
	s.wait(burstHitmark + s.pingmo.ParticleDelay + 10)
	if len(particles) != 1 || particles[0].Num != burstParticles {
		t.Fatalf("burst: expected one drop of %v particles, got %+v", burstParticles, particles)
	}
	burst := applied["Threefold Heart-Strings"]
	if burst.ICDTag != attacks.ICDTagNone || burst.Durability != 25 {
		t.Errorf("burst: ICD tag %v durability %v, want none / 25", burst.ICDTag, burst.Durability)
	}
	for s.pingmo.enigmas == 0 || s.pingmo.StatusIsActive(manifestCDKeys[lakeLotus]) {
		s.advance()
	}
	s.hit(s.pingmo.Index(), attacks.AttackTagNormal)
	s.wait(vistaDelay + 1)
	vista := applied[vistaAbils[lakeLotus]]
	if vista.ICDTag != attacks.ICDTagPingmoGadgetAttack || vista.ICDGroup != attacks.ICDGroupPingmoGadgetAttack || vista.Durability != 25 {
		t.Errorf("vista: ICD %v / %v durability %v", vista.ICDTag, vista.ICDGroup, vista.Durability)
	}

	// the group: the first hit of a 1.5 s window applies, the rest of the window does not
	trg := enemy.New(s.core, info.EnemyProfile{Level: 100, Resist: map[attributes.Element]float64{}, Pos: info.Coord{R: 1}})
	tag, grp := attacks.ICDTagPingmoGadgetAttack, attacks.ICDGroupPingmoGadgetAttack
	got := []float64{trg.WillApplyEle(tag, grp, 0), trg.WillApplyEle(tag, grp, 0), trg.WillApplyEle(tag, grp, 0)}
	s.wait(attacks.ICDGroupResetTimer[grp])
	got = append(got, trg.WillApplyEle(tag, grp, 0))
	if got[0] != 1 || got[1] != 0 || got[2] != 0 || got[3] != 1 {
		t.Fatalf("Pingmo_GadgetAttack applications %v, want [1 0 0 1]", got)
	}
	if attacks.ICDGroupResetTimer[grp] != 90 || attacks.ICDGroupDamageSequence[grp][0] != 1 {
		t.Fatalf("Pingmo_GadgetAttack timer %v damage %v", attacks.ICDGroupResetTimer[grp], attacks.ICDGroupDamageSequence[grp])
	}

	s.do(action.ActionCharge, keys.Pingmo)
	s.settle()
	if ca := applied["Charge Attack"]; ca.ICDGroup != attacks.ICDGroupPoleExtraAttack {
		t.Errorf("charged attack ICD group %v, want PoleExtraAttack", ca.ICDGroup)
	}
}

// The generic Grand Accord rule with two different characters (a Radiant Yang and a Profound Yin
// skill/burst within the pair window) is tested in internal/template/enlightenment with Keqing and
// Yelan, now that the aspect table is fixed.
