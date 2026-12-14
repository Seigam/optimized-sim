package character

import (
	"fmt"

	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/task"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

type Character interface {
	HP

	Init() error // init function built into every char to setup any variables etc.

	Attack(p map[string]int) (action.Info, error)
	Aimed(p map[string]int) (action.Info, error)
	ChargeAttack(p map[string]int) (action.Info, error)
	HighPlungeAttack(p map[string]int) (action.Info, error)
	LowPlungeAttack(p map[string]int) (action.Info, error)
	Skill(p map[string]int) (action.Info, error)
	Burst(p map[string]int) (action.Info, error)
	Dash(p map[string]int) (action.Info, error)
	Walk(p map[string]int) (action.Info, error)
	Jump(p map[string]int) (action.Info, error)

	ActionStam(a action.Action, p map[string]int) float64

	ActionReady(a action.Action, p map[string]int) (bool, action.Failure)
	NextQueueItemIsValid(targetChar keys.Char, a action.Action, p map[string]int) error
	SetCD(a action.Action, dur int)
	Cooldown(a action.Action) int
	ResetActionCooldown(a action.Action)
	ReduceActionCooldown(a action.Action, v int)
	Charges(a action.Action) int

	Snapshot(a *info.AttackInfo) info.Snapshot

	AddEnergy(src string, amt float64)

	ApplyHitlag(factor, dur float64)
	AnimationStartDelay(info.AnimationDelayKey) int

	Condition([]string) (any, error)

	ResetNormalCounter()
	NextNormalCounter() int
}

// HP contains info and helper for dealing with character hp
type HP interface {
	CurrentHPRatio() float64
	CurrentHP() float64
	CurrentHPDebt() float64
	CurrentHPDebtRatio() float64

	SetHPByAmount(float64)
	SetHPByRatio(float64)
	ModifyHPByAmount(float64)
	ModifyHPByRatio(float64)

	ModifyHPDebtByAmount(float64)
	ModifyHPDebtByRatio(float64)

	Heal(*info.HealInfo) (float64, float64) // return actual hp healed and amount of hp debt cleared
	Drain(*info.DrainInfo) float64

	ReceiveHeal(*info.HealInfo, float64) float64
}

type CharWrapper struct {
	index int
	f     *int // current frame
	debug bool // debug mode?
	Character
	events *event.Handler
	log    glog.Logger
	tasks  task.Tasker

	// base characteristics
	Base      info.CharacterBase
	Weapon    info.WeaponProfile
	Talents   info.TalentProfile
	CharZone  info.ZoneType
	CharBody  info.BodyType
	NormalCon int
	SkillCon  int
	BurstCon  int
	HasArkhe  bool
	IsHexerei bool
	Moonsign  int

	// osim: constellations switched off by a character correction (bit n = Cn), see ConsOn
	consOff uint32

	Equip struct {
		Weapon info.Weapon
		Sets   map[keys.Set]info.Set
	}

	// current status
	ParticleDelay int // character custom particle delay
	Energy        float64
	EnergyMax     float64
	// needed so that start hp is not influenced by hp mods added during team initialization
	StartHP      int
	StartHPRatio int

	// normal attack counter
	NormalHitNum  int // how many hits in a normal combo
	NormalCounter int

	// tags
	Tags      map[string]int
	BaseStats [attributes.EndStatType]float64

	// mods
	mods []modifier.Mod

	// dash cd: keeps track of remaining cd frames for off-field chars
	RemainingDashCD int
	DashLockout     bool

	// hitlag stuff
	TimePassed   int // how many frames have passed since start of sim
	frozenFrames int // how many frames are we still frozen for
	queue        *task.Handler
}

func New(
	p info.CharacterProfile,
	f *int, // current frame
	debug bool, // are we running in debug mode
	log glog.Logger, // logging, can be nil
	events *event.Handler, // event emitter
	tasker task.Tasker,
) (*CharWrapper, error) {
	c := &CharWrapper{
		Base:          p.Base,
		Weapon:        p.Weapon,
		Talents:       p.Talents,
		ParticleDelay: 100, // default particle delay
		log:           log,
		events:        events,
		tasks:         tasker,
		Tags:          make(map[string]int),
		mods:          make([]modifier.Mod, 0, 20),
		f:             f,
		debug:         debug,
	}
	c.queue = task.New(c.f)
	s := (*[attributes.EndStatType]float64)(p.Stats)
	c.BaseStats = *s
	c.Equip.Sets = make(map[keys.Set]info.Set)

	// set to -1 by default and let each char specify normal/skill/burst cons
	c.NormalCon = -1
	c.SkillCon = -1
	c.BurstCon = -1

	// check talents
	if c.Talents.Attack < 1 || c.Talents.Attack > 10 {
		return nil, fmt.Errorf("invalid talent lvl: attack - %v", c.Talents.Attack)
	}
	if c.Talents.Skill < 1 || c.Talents.Skill > 10 {
		return nil, fmt.Errorf("invalid talent lvl: skill - %v", c.Talents.Skill)
	}
	if c.Talents.Burst < 1 || c.Talents.Burst > 10 {
		return nil, fmt.Errorf("invalid talent lvl: burst - %v", c.Talents.Burst)
	}

	// osim: character corrections (constellation switches) before the character's NewChar runs
	if OnNew != nil {
		OnNew(c)
	}

	return c, nil
}

// osim: hooks for optimized-sim character corrections (set by pkg/osim; nil upstream).
var (
	// OnProfile runs first in core.AddChar, before the character is created: it may return an
	// edited copy of the profile (character corrections: betaKit sets the beta param). It must not
	// modify the maps of the profile it gets (they belong to the parsed config, shared by runs).
	OnProfile func(p info.CharacterProfile) info.CharacterProfile
	// OnNew runs at the end of New, before the character's own NewChar.
	OnNew func(c *CharWrapper)
	// OnAdded runs after the character's NewChar, before its starting energy is set (core.AddChar).
	OnAdded func(c *CharWrapper)
	// OnBaseStats runs at the end of UpdateBaseStats; base is the character's own base stats
	// (level curve and ascension, without the weapon), as added to BaseStats.
	OnBaseStats func(c *CharWrapper, base []float64)
)

// osim: ConsOn reports whether the character has constellation n and its effect is not switched
// off by a character correction. Character code checks constellations with ConsOn(n) instead of
// Base.Cons >= n (tools/engine-patches/cons-on.mjs); while nothing is switched off they are the same.
func (c *CharWrapper) ConsOn(n int) bool {
	if c.Base.Cons < n {
		return false
	}
	return n < 1 || n > 31 || c.consOff&(1<<uint(n)) == 0
}

// osim: SetConsOff switches the character's own effect of constellation n (1-31) off or on again.
func (c *CharWrapper) SetConsOff(n int, off bool) {
	if n < 1 || n > 31 {
		return
	}
	if off {
		c.consOff |= 1 << uint(n)
	} else {
		c.consOff &^= 1 << uint(n)
	}
}

func (c *CharWrapper) SetIndex(index int) {
	c.index = index
}

func (c *CharWrapper) Index() int {
	return c.index
}

func (c *CharWrapper) SetWeapon(w info.Weapon) {
	c.Equip.Weapon = w
}

func (c *CharWrapper) SetArtifactSet(key keys.Set, set info.Set) {
	c.Equip.Sets[key] = set
}

func (c *CharWrapper) Tag(key string) int {
	return c.Tags[key]
}

func (c *CharWrapper) SetTag(key string, val int) {
	c.Tags[key] = val
}

func (c *CharWrapper) RemoveTag(key string) {
	delete(c.Tags, key)
}

func (c *CharWrapper) consCheck() {
	consUnset := 0
	if c.NormalCon < 0 {
		consUnset++
	}
	if c.SkillCon < 0 {
		consUnset++
	}
	if c.BurstCon < 0 {
		consUnset++
	}
	if consUnset != 1 {
		panic(fmt.Sprintf("cons not set properly for %v, please set two out of three values:\nNormalCon: %v\nSkillCon: %v\nBurstCon: %v", c.Base.Key.String(), c.NormalCon, c.SkillCon, c.BurstCon))
	}
}

func (c *CharWrapper) TalentLvlAttack() int {
	c.consCheck()
	add := -1
	if c.Tags[keys.ChildePassive] > 0 {
		add++
	}
	if c.NormalCon > 0 && c.ConsOn(c.NormalCon) { // osim: was c.Base.Cons >= c.NormalCon
		add += 3
	}
	if add >= 4 {
		add = 4
	}
	return c.Talents.Attack + add
}

func (c *CharWrapper) TalentLvlSkill() int {
	c.consCheck()
	add := -1
	if c.Tags[keys.SkirkPassive] > 0 {
		add++
	}
	if c.SkillCon > 0 && c.ConsOn(c.SkillCon) { // osim: was c.Base.Cons >= c.SkillCon
		add += 3
	}
	if add >= 4 {
		add = 4
	}
	return c.Talents.Skill + add
}

func (c *CharWrapper) TalentLvlBurst() int {
	c.consCheck()
	add := -1
	if c.BurstCon > 0 && c.ConsOn(c.BurstCon) { // osim: was c.Base.Cons >= c.BurstCon
		add += 3
	}
	if add >= 4 {
		add = 4
	}
	return c.Talents.Burst + add
}

type Particle struct {
	Source string
	Num    float64
	Ele    attributes.Element
}
