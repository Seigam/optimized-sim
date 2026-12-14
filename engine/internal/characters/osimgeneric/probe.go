package osimgeneric

import (
	"errors"
	"fmt"
	"slices"

	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/catalog"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
)

// Template frames live in unexported package variables of each character, so they are read
// by running the template character in a scratch core: every action is executed once and its
// cancel frames are recorded, together with the frames its damage lands on (relative to the
// action start). Hitlag is off in the scratch core.

// probed is one recorded action of the template.
type probed struct {
	frames    frameTable
	hitFrames []int
}

type probeResult struct {
	normal []probed
	charge *probed
	low    *probed
	high   *probed
	skill  *probed
	burst  *probed
}

const (
	probeHitWindow = 180 // frames after the animation in which hits still count as the action's
	maxProbeSteps  = 10
)

var errProbeAction = errors.New("action not available on template")

func newProbeCore(k keys.Char) (*core.Core, *character.CharWrapper, error) {
	c, err := core.New(core.Opt{Seed: 1})
	if err != nil {
		return nil, nil, err
	}
	c.Combat.SetPlayer(avatar.New(c, info.Point{X: 0, Y: 0}, 1))
	trg := enemy.New(c, info.EnemyProfile{
		Level:  100,
		Resist: make(map[attributes.Element]float64),
		Pos:    info.Coord{X: 0, Y: 2, R: 1},
	})
	c.Combat.AddEnemy(trg)

	data := catalog.CharacterMap[k]
	if data == nil {
		return nil, nil, fmt.Errorf("no data for template %v", k)
	}
	p := info.CharacterProfile{
		Weapon:       info.WeaponProfile{Key: keys.DullBlade, Level: 1, MaxLevel: 20, Refine: 1, Params: map[string]int{}},
		Stats:        make([]float64, attributes.EndStatType),
		StatsByLabel: map[string][]float64{},
		Sets:         map[keys.Set]int{},
		SetParams:    map[keys.Set]map[string]int{},
		Params:       map[string]int{},
		Talents:      info.TalentProfile{Attack: 9, Skill: 9, Burst: 9},
	}
	p.Base.Key = k
	p.Base.Level = 90
	p.Base.MaxLevel = 90
	p.Base.Element = info.ConvertProtoElement(data.Element)
	idx, err := c.AddChar(p)
	if err != nil {
		return nil, nil, err
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		return nil, nil, err
	}
	c.Combat.DefaultTarget = trg.Key()
	c.Flags.IgnoreBurstEnergy = true
	c.F++
	if err := c.Tick(); err != nil {
		return nil, nil, err
	}
	return c, c.Player.ByIndex(idx), nil
}

func callAction(ch *character.CharWrapper, a action.Action, p map[string]int) (action.Info, error) {
	switch a {
	case action.ActionAttack:
		return ch.Attack(p)
	case action.ActionCharge:
		return ch.ChargeAttack(p)
	case action.ActionAim:
		return ch.Aimed(p)
	case action.ActionLowPlunge:
		return ch.LowPlungeAttack(p)
	case action.ActionHighPlunge:
		return ch.HighPlungeAttack(p)
	case action.ActionSkill:
		return ch.Skill(p)
	case action.ActionBurst:
		return ch.Burst(p)
	}
	return action.Info{}, errProbeAction
}

func tagsFor(a action.Action) []attacks.AttackTag {
	switch a {
	case action.ActionAttack:
		return []attacks.AttackTag{attacks.AttackTagNormal}
	case action.ActionCharge, action.ActionAim:
		return []attacks.AttackTag{attacks.AttackTagExtra}
	case action.ActionLowPlunge, action.ActionHighPlunge:
		return []attacks.AttackTag{attacks.AttackTagPlunge}
	case action.ActionSkill:
		return []attacks.AttackTag{attacks.AttackTagElementalArt, attacks.AttackTagElementalArtHold}
	case action.ActionBurst:
		return []attacks.AttackTag{attacks.AttackTagElementalBurst}
	}
	return nil
}

// runAction executes a on the active character the way the player handler does, records its
// frames, then advances the core until the animation (plus a window) is over, recording when
// the action's damage lands.
func runAction(c *core.Core, ch *character.CharWrapper, a action.Action) (*probed, error) {
	start := c.F
	var hits []int
	tags := tagsFor(a)
	const key = "osim-template-probe"
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		atk, ok := args[1].(*info.AttackEvent)
		if !ok || atk.Info.ActorIndex != ch.Index() || !slices.Contains(tags, atk.Info.AttackTag) {
			return
		}
		hits = append(hits, c.F-start)
	}, key)
	defer c.Events.Unsubscribe(event.OnEnemyDamage, key)

	p := map[string]int{}
	ai, err := callAction(ch, a, p)
	if err != nil {
		return nil, err
	}
	if ai.Frames == nil || ai.AnimationLength <= 0 {
		return nil, fmt.Errorf("%v returned no frames", a)
	}
	c.Player.SetActionUsed(c.Player.Active(), a, &ai)
	c.Player.LastAction.Type = a
	c.Player.LastAction.Param = p
	c.Player.LastAction.Char = c.Player.Active()
	c.Player.LastAction.UsedAt = c.F

	var t frameTable
	for next := range action.EndActionType {
		t.next[next] = ai.Frames(next)
	}
	t.anim = ai.AnimationLength
	t.canQueue = ai.CanQueueAfter
	t.fix()

	end := start + ai.AnimationLength + probeHitWindow
	for c.F < end {
		c.F++
		if err := c.Tick(); err != nil {
			return nil, err
		}
	}
	slices.Sort(hits)
	return &probed{frames: t, hitFrames: hits}, nil
}

// probeTemplate records the frames of the template character's normal attack chain, charged
// attack, plunges, skill and burst. Actions the template does not have are left nil.
func probeTemplate(k keys.Char) (res *probeResult, err error) {
	defer func() {
		if r := recover(); r != nil {
			res = nil
			err = fmt.Errorf("probing template %v failed: %v", k, r)
		}
	}()
	if _, ok := core.NewCharFuncMap[k]; !ok {
		return nil, fmt.Errorf("template %v is not available in this engine", k)
	}
	res = &probeResult{}

	// normal attack chain, one step after the other
	c, ch, err := newProbeCore(k)
	if err != nil {
		return nil, err
	}
	steps := min(max(ch.NormalHitNum, 1), maxProbeSteps)
	for range steps {
		pr, err := runAction(c, ch, action.ActionAttack)
		if err != nil {
			break
		}
		res.normal = append(res.normal, *pr)
	}

	// charged attack after N1 (sword and polearm users need it); bows use the aimed shot
	if c, ch, err = newProbeCore(k); err == nil {
		chargeAction := action.ActionCharge
		if ch.Weapon.Class == info.WeaponClassBow {
			chargeAction = action.ActionAim
		} else if _, err := runAction(c, ch, action.ActionAttack); err != nil {
			chargeAction = action.InvalidAction
		}
		if chargeAction != action.InvalidAction {
			if pr, err := runAction(c, ch, chargeAction); err == nil {
				res.charge = pr
			}
		}
	}

	// plunges need an airborne state; use the one Xianyun's burst gives
	for _, a := range []action.Action{action.ActionLowPlunge, action.ActionHighPlunge} {
		if c, ch, err = newProbeCore(k); err != nil {
			continue
		}
		if err := c.Player.SetAirborne(player.AirborneXianyun); err != nil {
			continue
		}
		pr, err := runAction(c, ch, a)
		if err != nil {
			continue
		}
		if a == action.ActionLowPlunge {
			res.low = pr
		} else {
			res.high = pr
		}
	}

	if c, ch, err = newProbeCore(k); err == nil {
		if pr, err := runAction(c, ch, action.ActionSkill); err == nil {
			res.skill = pr
		}
	}
	if c, ch, err = newProbeCore(k); err == nil {
		if pr, err := runAction(c, ch, action.ActionBurst); err == nil {
			res.burst = pr
		}
	}
	return res, nil
}
