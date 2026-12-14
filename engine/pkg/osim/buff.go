package osim

import (
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"

	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

// buff is a compiled CustomBuff.
type buff struct {
	id        string
	name      string
	scope     string
	applies   selector
	charFx    []effect
	enemyFx   []effect
	permanent bool
	trigger   *trigger
	refreshOn *trigger // nil = none (≥ 0.5.0)
	dur       int      // frames
	cd        int      // frames
	maxStacks int
	refresh   string       // reset | extend | ignore
	requires  *requirement // nil = always active (≥ 0.5.0)
	stackKey  string       // "" = stacks with everything (≥ 0.5.0)
	energy    float64      // energy effects: flat energy per accepted trigger (≥ 0.6.0)
}

// requirement is a compiled Requirement: at least atLeast team members of region.
type requirement struct {
	region  string
	atLeast int
}

// trigger is a compiled Trigger (the main trigger or refreshOn).
type trigger struct {
	events    []string            // the event, then alsoOn; deduplicated
	by        selector            // any | element | character | region
	reactions []event.Event       // events of the "reaction" event
	tags      []attacks.AttackTag // move filter of damage/reaction events; nil = any move
}

// triggerEvents are the TS TriggerEvent values.
var triggerEvents = map[string]bool{
	"burst": true, "skill": true, "normal": true, "charged": true, "plunge": true,
	"swap": true, "damage": true, "reaction": true,
}

var reactionEvents = map[string][]event.Event{
	"overload":         {event.OnOverload},
	"overloaded":       {event.OnOverload},
	"superconduct":     {event.OnSuperconduct},
	"melt":             {event.OnMelt},
	"vaporize":         {event.OnVaporize},
	"frozen":           {event.OnFrozen},
	"freeze":           {event.OnFrozen},
	"electrocharged":   {event.OnElectroCharged},
	"ec":               {event.OnElectroCharged},
	"swirl":            {event.OnSwirlHydro, event.OnSwirlCryo, event.OnSwirlElectro, event.OnSwirlPyro},
	"swirlhydro":       {event.OnSwirlHydro},
	"swirlcryo":        {event.OnSwirlCryo},
	"swirlelectro":     {event.OnSwirlElectro},
	"swirlpyro":        {event.OnSwirlPyro},
	"crystallize":      {event.OnCrystallizeHydro, event.OnCrystallizeCryo, event.OnCrystallizeElectro, event.OnCrystallizePyro},
	"aggravate":        {event.OnAggravate},
	"spread":           {event.OnSpread},
	"quicken":          {event.OnQuicken},
	"bloom":            {event.OnBloom},
	"hyperbloom":       {event.OnHyperbloom},
	"burgeon":          {event.OnBurgeon},
	"burning":          {event.OnBurning},
	"lunarcharged":     {event.OnLunarCharged},
	"lunarbloom":       {event.OnLunarBloom},
	"lunarcrystallize": {event.OnLunarCrystallize},
	"stellarconduct":   {event.OnStellarConduct},
	"stellarswirl":     {event.OnStellarSwirl},
	"shatter":          {event.OnShatter},
	"shattered":        {event.OnShatter},
}

func allReactionEvents() []event.Event {
	out := make([]event.Event, 0, int(event.ReactionEventEndDelim-event.ReactionEventStartDelim))
	for e := event.ReactionEventStartDelim + 1; e < event.ReactionEventEndDelim; e++ {
		out = append(out, e)
	}
	return out
}

func compileBuff(in *Buff, forceEnemy bool, custom map[string]keys.Char) (*buff, error) {
	var errs []error
	b := &buff{id: in.ID, name: in.Name, scope: strings.ToLower(in.Scope)}
	if forceEnemy {
		b.scope = "enemy"
	}
	switch b.scope {
	case "character", "team", "enemy":
	case "":
		b.scope = "team"
	default:
		errs = append(errs, fmt.Errorf("scope must be character, team or enemy, got %q", in.Scope))
	}
	sel, err := compileSelector(in.AppliesTo, "all", custom)
	if err != nil {
		errs = append(errs, fmt.Errorf("appliesTo: %w", err))
	}
	if sel.kind == "any" {
		sel.kind = "all"
	}
	b.applies = sel

	if len(in.Effects) == 0 {
		errs = append(errs, errors.New("no effects"))
	}
	for _, e := range in.Effects {
		fx, err := compileEffect(e)
		if err != nil {
			errs = append(errs, err)
			continue
		}
		if fx.enemy() {
			b.enemyFx = append(b.enemyFx, fx)
		} else {
			b.charFx = append(b.charFx, fx)
		}
	}
	for _, fx := range b.charFx {
		if fx.kind == effEnergy {
			b.energy += fx.value
		}
	}
	if b.scope == "enemy" && len(b.charFx) > 0 {
		errs = append(errs, fmt.Errorf("scope enemy only takes enemy effects (def_shred_, res_shred_, <element>_res_shred_, <element>_enemyRes_), got %v", b.charFx[0].key))
	}

	switch strings.ToLower(in.Timing.Kind) {
	case "permanent", "":
		b.permanent = true
		b.maxStacks = 1
		if in.Timing.RefreshOn != nil {
			errs = append(errs, errors.New("refreshOn needs a triggered buff"))
		}
		for _, fx := range b.charFx {
			if fx.kind == effEnergy {
				errs = append(errs, errors.New("energy only works in triggered buffs"))
				break
			}
		}
	case "triggered":
		t := in.Timing
		if t.Trigger == nil {
			errs = append(errs, errors.New("triggered buff needs a trigger"))
			break
		}
		if t.DurationS <= 0 {
			errs = append(errs, errors.New("durationS must be > 0"))
		}
		if t.CooldownS < 0 {
			errs = append(errs, errors.New("cooldownS must be >= 0"))
		}
		b.dur = max(secToFrames(t.DurationS), 1)
		b.cd = secToFrames(t.CooldownS)
		b.maxStacks = t.MaxStacks
		if b.maxStacks == 0 {
			b.maxStacks = 1
		}
		if b.maxStacks < 1 {
			errs = append(errs, errors.New("maxStacks must be >= 1"))
		}
		b.refresh = strings.ToLower(t.Refresh)
		switch b.refresh {
		case "":
			b.refresh = "reset"
		case "reset", "extend", "ignore":
		default:
			errs = append(errs, fmt.Errorf("refresh must be reset, extend or ignore, got %q", t.Refresh))
		}
		tr, terrs := compileTrigger(t.Trigger, "trigger", custom)
		errs = append(errs, terrs...)
		b.trigger = tr
		if t.RefreshOn != nil {
			rt, rerrs := compileTrigger(t.RefreshOn, "refreshOn", custom)
			errs = append(errs, rerrs...)
			b.refreshOn = rt
		}
	default:
		errs = append(errs, fmt.Errorf("timing.kind must be permanent or triggered, got %q", in.Timing.Kind))
	}

	if r := in.Requires; r != nil {
		region, err := parseRegion(r.Region)
		if err != nil {
			errs = append(errs, fmt.Errorf("requires: %w", err))
		}
		if r.AtLeast < 1 || r.AtLeast > 4 {
			errs = append(errs, fmt.Errorf("requires.atLeast must be 1-4, got %v", r.AtLeast))
		}
		b.requires = &requirement{region: region, atLeast: r.AtLeast}
	}
	b.stackKey = strings.TrimSpace(in.StackKey)

	if err := errors.Join(errs...); err != nil {
		return nil, err
	}
	return b, nil
}

// compileTrigger compiles the main trigger (field "trigger") or refreshOn (field "refreshOn").
func compileTrigger(in *Trigger, field string, custom map[string]keys.Char) (*trigger, []error) {
	var errs []error
	tr := &trigger{}
	add := func(raw, what string) {
		ev := strings.ToLower(raw)
		if !triggerEvents[ev] {
			errs = append(errs, fmt.Errorf("unknown %v %q", what, raw))
			return
		}
		if !slices.Contains(tr.events, ev) {
			tr.events = append(tr.events, ev)
		}
	}
	add(in.Event, field+" event")
	for _, ev := range in.AlsoOn {
		add(ev, field+".alsoOn event")
	}
	if slices.Contains(tr.events, "reaction") {
		r := normalizeName(in.Reaction)
		if r == "" || r == "any" {
			tr.reactions = allReactionEvents()
		} else if evs, ok := reactionEvents[r]; ok {
			tr.reactions = evs
		} else {
			prefix := ""
			if field != "trigger" {
				prefix = field + ": "
			}
			errs = append(errs, fmt.Errorf("%vunknown reaction %q", prefix, in.Reaction))
		}
	}
	by, err := compileSelector(in.By, "any", custom)
	if err != nil {
		errs = append(errs, fmt.Errorf("%v.by: %w", field, err))
	}
	if by.kind == "all" {
		by.kind = "any"
	}
	if by.kind == "active" {
		errs = append(errs, fmt.Errorf("%v.by cannot be active", field))
	}
	tr.by = by
	// move: one move or (≥ 0.6.0) several; a hit of any of them matches
	if len(in.Move) > 0 {
		for _, m := range in.Move {
			tags, ok := goMoves[strings.ToLower(strings.TrimSpace(m))]
			if !ok {
				errs = append(errs, fmt.Errorf("%v.move: unknown move %q (normal, charged, plunging, skill, burst)", field, m))
				continue
			}
			for _, tag := range tags {
				if !slices.Contains(tr.tags, tag) {
					tr.tags = append(tr.tags, tag)
				}
			}
		}
		for _, ev := range tr.events {
			if ev != "damage" && ev != "reaction" {
				errs = append(errs, fmt.Errorf("%v.move only works with damage or reaction events, got %q", field, ev))
				break
			}
		}
	}
	return tr, errs
}

// accepts applies the trigger's filters to an event ev caused by the character at index actor.
// atk is the attack of damage and reaction events (nil for the others). byIndex is the resolved
// {character} of by (-1 otherwise).
func (tr *trigger) accepts(c *core.Core, ev string, actor int, atk *info.AttackEvent, byIndex int) bool {
	member := func() *character.CharWrapper {
		if actor < 0 || actor >= len(c.Player.Chars()) {
			return nil
		}
		return c.Player.ByIndex(actor)
	}
	switch tr.by.kind {
	case "element":
		// damage: the by-element filter matches the damage element, not the character's
		if ev == "damage" {
			if atk == nil || atk.Info.Element != tr.by.element {
				return false
			}
		} else if ch := member(); ch == nil || ch.Base.Element != tr.by.element {
			return false
		}
	case "character":
		if actor != byIndex {
			return false
		}
	case "region":
		if ch := member(); ch == nil || !inRegion(ch, tr.by.region) {
			return false
		}
	}
	if tr.tags != nil && (atk == nil || !slices.Contains(tr.tags, atk.Info.AttackTag)) {
		return false
	}
	return true
}

// ---------- runtime ----------

// instance is one buff attached to one run.
type instance struct {
	c          *core.Core
	b          *buff
	key        string // key prefix of this instance (event subscriptions)
	modKey     string // mod key prefix: key, or the stack key's (shared by every buff with it)
	targets    []*character.CharWrapper
	activeOnly bool
	owner      int
	stacks     int
	start      int // frame the buff last (re)started
	expiry     int // -1 = permanent
	cdUntil    int
	gen        int
}

// usesSelf reports whether the buff refers to the character a passive belongs to.
func (b *buff) usesSelf() bool {
	if b.applies.kind == "character" && b.applies.char.self {
		return true
	}
	for _, tr := range []*trigger{b.trigger, b.refreshOn} {
		if tr != nil && tr.by.kind == "character" && tr.by.char.self {
			return true
		}
	}
	return false
}

// stackModKey is the mod key prefix of every buff with the stack key k.
func stackModKey(k string) string { return "osim-stack-" + k }

// countRegion counts the team members of a region.
func countRegion(c *core.Core, region string) int {
	n := 0
	for _, ch := range c.Player.Chars() {
		if inRegion(ch, region) {
			n++
		}
	}
	return n
}

// permanentEnemyDur is the duration of permanent enemy debuffs: 100 hours.
const permanentEnemyDur = 100 * 60 * 60 * 60

func attachedFlag(id, target string) string { return "osim:buff:" + id + "|" + target }

// Attach attaches a registered buff to the run in c. target overrides appliesTo: "" or "team"
// keep the registered selector; "all", "active" or a character name/alias pick other members.
// owner is the character index a passive belongs to (-1 if none). It returns false when the
// buff is already attached with the same target.
func Attach(c *core.Core, id, target string, owner int) (bool, error) {
	reg := current()
	b, ok := reg.buffs[id]
	if !ok {
		return false, fmt.Errorf("unknown buff id %q (register it with registerCustomContent)", id)
	}
	// a buff that refers to "self" is attached once per owner; anything else once per target
	suffix := ""
	if owner >= 0 && b.usesSelf() {
		suffix = "#" + strconv.Itoa(owner)
	}
	flag := attachedFlag(id, target+suffix)
	if c.Flags.Custom[flag] != 0 {
		return false, nil
	}

	sel := b.applies
	switch t := strings.ToLower(strings.TrimSpace(target)); t {
	case "", "team", "default":
	case "all", "active":
		sel = selector{kind: t}
	case "enemy":
		if len(b.charFx) > 0 {
			return false, fmt.Errorf("buff %q has character effects; target enemy only fits enemy debuffs", id)
		}
	default:
		ref, err := resolveCharRef(target, reg.custom)
		if err != nil {
			return false, err
		}
		sel = selector{kind: "character", char: ref}
	}

	in := &instance{
		c:     c,
		b:     b,
		key:   "osim-" + id,
		owner: owner,
	}
	if target != "" {
		in.key += "@" + normalizeName(target)
	}
	in.key += suffix
	in.modKey = in.key
	if b.stackKey != "" {
		in.modKey = stackModKey(b.stackKey)
	}
	in.targets, in.activeOnly = pickTargets(c, sel, owner)

	c.Flags.Custom[flag] = 1

	// a team requirement is checked once: the team does not change during a run
	if r := b.requires; r != nil {
		if n := countRegion(c, r.region); n < r.atLeast {
			if c.Flags.LogDebug {
				c.Log.NewEvent("osim_buff inactive: "+id, glog.LogUserEvent, -1).
					Write("name", b.name).
					Write("reason", fmt.Sprintf("requires at least %v %v members, the team has %v", r.atLeast, r.region, n)).
					Write("requires_region", r.region).
					Write("requires_at_least", r.atLeast).
					Write("team_count", n)
			}
			return true, nil
		}
	}

	if c.Flags.LogDebug {
		names := make([]string, 0, len(in.targets))
		for _, t := range in.targets {
			names = append(names, t.Base.Key.String())
		}
		evt := c.Log.NewEvent("osim_buff attached: "+id, glog.LogUserEvent, -1).
			Write("name", b.name).
			Write("targets", strings.Join(names, ",")).
			Write("active_only", in.activeOnly).
			Write("enemy_effects", len(b.enemyFx)).
			Write("permanent", b.permanent)
		if b.stackKey != "" {
			evt.Write("stack_key", b.stackKey)
		}
	}

	if b.permanent {
		in.stacks = 1
		in.start = c.F
		in.expiry = -1
		in.apply()
		if len(b.enemyFx) > 0 {
			c.Events.Subscribe(event.OnEnemyAdded, func(args ...any) {
				if e, ok := args[0].(info.Enemy); ok {
					in.applyEnemy(e)
				}
			}, in.key+"-enemy-added")
		}
		return true, nil
	}

	in.listen(b.trigger, in.key+"-trigger", in.fire)
	if b.refreshOn != nil {
		in.listen(b.refreshOn, in.key+"-refresh", in.refreshNow)
	}
	return true, nil
}

func pickTargets(c *core.Core, sel selector, owner int) ([]*character.CharWrapper, bool) {
	chars := c.Player.Chars()
	switch sel.kind {
	case "active":
		return chars, true
	case "element":
		var out []*character.CharWrapper
		for _, ch := range chars {
			if ch.Base.Element == sel.element {
				out = append(out, ch)
			}
		}
		return out, false
	case "region":
		var out []*character.CharWrapper
		for _, ch := range chars {
			if inRegion(ch, sel.region) {
				out = append(out, ch)
			}
		}
		return out, false
	case "character":
		if i := resolveIndex(c, sel.char, owner); i >= 0 {
			return []*character.CharWrapper{c.Player.ByIndex(i)}, false
		}
		return nil, false
	default: // all
		return chars, false
	}
}

// resolveIndex returns the team index of a character reference, or -1 if not on the team.
func resolveIndex(c *core.Core, ref charRef, owner int) int {
	if ref.self {
		return owner
	}
	for _, k := range ref.keys {
		if ch, ok := c.Player.ByKey(k); ok {
			return ch.Index()
		}
	}
	return -1
}

// listen subscribes a trigger's events under key; fire runs for every event that passes the
// trigger's filters, with the index of the character that caused it. Used for the main trigger
// (fire) and refreshOn (refreshNow).
func (in *instance) listen(tr *trigger, key string, fire func(actor int)) {
	c := in.c
	byIndex := -1
	if tr.by.kind == "character" {
		byIndex = resolveIndex(c, tr.by.char, in.owner)
		if byIndex < 0 {
			return // the trigger character is not on this team: never fires
		}
	}
	for _, ev := range tr.events {
		handle := func(actor int, atk *info.AttackEvent) {
			if tr.accepts(c, ev, actor, atk, byIndex) {
				fire(actor)
			}
		}
		active := func(args ...any) { handle(c.Player.Active(), nil) }
		fromAttack := func(args ...any) {
			if len(args) < 2 {
				return
			}
			atk, ok := args[1].(*info.AttackEvent)
			if !ok {
				return
			}
			handle(atk.Info.ActorIndex, atk)
		}
		switch ev {
		case "burst":
			c.Events.Subscribe(event.OnBurst, active, key)
		case "skill":
			c.Events.Subscribe(event.OnSkill, active, key)
		case "normal":
			c.Events.Subscribe(event.OnAttack, active, key)
		case "charged":
			c.Events.Subscribe(event.OnChargeAttack, active, key)
			c.Events.Subscribe(event.OnAimShoot, active, key)
		case "plunge":
			c.Events.Subscribe(event.OnPlunge, active, key)
		case "swap":
			c.Events.Subscribe(event.OnCharacterSwap, func(args ...any) {
				if len(args) < 2 {
					return
				}
				if next, ok := args[1].(int); ok {
					handle(next, nil)
				}
			}, key)
		case "damage":
			c.Events.Subscribe(event.OnEnemyDamage, fromAttack, key)
		case "reaction":
			for _, e := range tr.reactions {
				c.Events.Subscribe(e, fromAttack, key)
			}
		}
	}
}

// refreshNow handles a refreshOn event: while the buff is active its expiry becomes now +
// duration (never earlier than it was); stacks, the windows' start and the cooldown stay as
// they are. While inactive it does nothing.
func (in *instance) refreshNow(actor int) {
	c := in.c
	f := c.F
	if in.stacks <= 0 || in.expiry <= f {
		return
	}
	in.expiry = max(in.expiry, f+in.b.dur)
	if c.Flags.LogDebug {
		c.Log.NewEvent("osim_buff refreshed: "+in.b.id, glog.LogUserEvent, actor).
			Write("stacks", in.stacks).
			Write("expiry", in.expiry)
	}
	in.apply()
}

// fire handles an accepted trigger event caused by the character at index actor.
func (in *instance) fire(actor int) {
	c := in.c
	f := c.F
	if f < in.cdUntil {
		return
	}
	activeNow := in.stacks > 0 && in.expiry > f
	if !activeNow {
		in.stacks = 1
		in.start = f
		in.expiry = f + in.b.dur
	} else {
		in.stacks = min(in.stacks+1, in.b.maxStacks)
		switch in.b.refresh {
		case "reset":
			in.start = f
			in.expiry = f + in.b.dur
		case "extend":
			in.expiry += in.b.dur
		case "ignore":
		}
	}
	if in.b.cd > 0 {
		in.cdUntil = f + in.b.cd
	}
	if c.Flags.LogDebug {
		c.Log.NewEvent("osim_buff triggered: "+in.b.id, glog.LogUserEvent, actor).
			Write("stacks", in.stacks).
			Write("expiry", in.expiry).
			Write("cd_until", in.cdUntil)
	}
	in.apply()
	in.giveEnergy()
}

// giveEnergy adds the buff's energy effects to every target (active-only: the active one) once
// per accepted trigger: not multiplied by stacks, windows ignored (≥ 0.6.0).
func (in *instance) giveEnergy() {
	if in.b.energy == 0 {
		return
	}
	for _, ch := range in.targets {
		if in.usable(ch) {
			ch.AddEnergy(in.key, in.b.energy)
		}
	}
}

func (in *instance) remaining() int {
	if in.expiry < 0 {
		return -1
	}
	return in.expiry - in.c.F
}

func (in *instance) usable(ch *character.CharWrapper) bool {
	if in.activeOnly && in.c.Player.Active() != ch.Index() {
		return false
	}
	return true
}

// apply (re)adds the mods for the current stacks and expiry.
func (in *instance) apply() {
	dur := in.remaining()
	if dur == 0 {
		return
	}
	var stat, atk, cd []*effect
	for i := range in.b.charFx {
		fx := &in.b.charFx[i]
		switch fx.kind {
		case effStat:
			stat = append(stat, fx)
		case effCDRed:
			cd = append(cd, fx)
		case effEnergy:
			// given per accepted trigger (giveEnergy), not a mod
		default:
			atk = append(atk, fx)
		}
	}
	for _, ch := range in.targets {
		if len(stat) > 0 {
			in.addStatMod(ch, stat, dur)
		}
		if len(atk) > 0 {
			in.addAttackMod(ch, atk, dur)
		}
		if len(cd) > 0 {
			in.addCooldownMod(ch, cd, dur)
		}
	}
	if len(in.b.enemyFx) > 0 {
		in.gen++
		for _, t := range in.c.Combat.Enemies() {
			if e, ok := t.(info.Enemy); ok {
				in.applyEnemy(e)
			}
		}
	}
}

func (in *instance) addStatMod(ch *character.CharWrapper, fx []*effect, dur int) {
	affected := fx[0].stat
	for _, e := range fx {
		if e.stat != affected || len(e.stats) != 1 {
			affected = attributes.NoStat
		}
	}
	buf := make([]float64, attributes.EndStatType)
	ch.AddStatMod(character.StatMod{
		Base:         modifier.NewBase(in.modKey, dur),
		AffectedStat: affected,
		Amount: func() []float64 {
			if !in.usable(ch) {
				return nil
			}
			elapsed := in.c.F - in.start
			for _, e := range fx {
				for _, s := range e.stats {
					buf[s] = 0
				}
			}
			hit := false
			for _, e := range fx {
				if e.inWindow(elapsed) {
					for _, s := range e.stats {
						buf[s] += e.value * float64(in.stacks)
					}
					hit = true
				}
			}
			if !hit {
				return nil
			}
			return buf
		},
	})
}

func (in *instance) addAttackMod(ch *character.CharWrapper, fx []*effect, dur int) {
	buf := make([]float64, attributes.EndStatType)
	ch.AddAttackMod(character.AttackMod{
		Base: modifier.NewBase(in.modKey+"-atk", dur),
		Amount: func(atk *info.AttackEvent, _ info.Target) []float64 {
			if !in.usable(ch) {
				return nil
			}
			elapsed := in.c.F - in.start
			buf[attributes.DmgP], buf[attributes.CR], buf[attributes.CD] = 0, 0, 0
			anyStat := false
			for _, e := range fx {
				if !e.inWindow(elapsed) || !e.matches(atk) {
					continue
				}
				v := e.value * float64(in.stacks)
				switch e.kind {
				case effAtkDmg:
					buf[attributes.DmgP] += v
					anyStat = true
				case effAtkCR:
					buf[attributes.CR] += v
					anyStat = true
				case effAtkCD:
					buf[attributes.CD] += v
					anyStat = true
				case effFlatDmg:
					atk.Info.FlatDmg += v
				case effMV:
					// the attack is a per-target copy (combat.ApplyAttack), so this does not compound
					atk.Info.Mult *= 1 + v
				case effSpecial:
					atk.Info.Elevation += v
				}
			}
			if !anyStat {
				return nil
			}
			return buf
		},
	})
}

func (e *effect) matches(atk *info.AttackEvent) bool {
	if e.element != attributes.NoElement && atk.Info.Element != e.element {
		return false
	}
	if e.tags == nil {
		return true
	}
	for _, t := range e.tags {
		if atk.Info.AttackTag == t {
			return true
		}
	}
	return false
}

func (in *instance) addCooldownMod(ch *character.CharWrapper, fx []*effect, dur int) {
	ch.AddCooldownMod(character.CooldownMod{
		Base: modifier.NewBase(in.modKey+"-cd", dur),
		Amount: func(a action.Action) float64 {
			if !in.usable(ch) {
				return 0
			}
			elapsed := in.c.F - in.start
			v := 0.0
			for _, e := range fx {
				if !e.inWindow(elapsed) {
					continue
				}
				for _, x := range e.actions {
					if x == a {
						v -= e.value * float64(in.stacks)
					}
				}
			}
			return v
		},
	})
}

// applyEnemy adds the enemy effects to one enemy for the current activation. Effects with a
// window are added when the window opens (if the buff is still in the same activation).
func (in *instance) applyEnemy(e info.Enemy) {
	f := in.c.F
	for i := range in.b.enemyFx {
		fx := &in.b.enemyFx[i]
		begin := in.start + fx.from
		end := -1
		if fx.to >= 0 {
			end = in.start + fx.to
		}
		if in.expiry >= 0 && (end < 0 || in.expiry < end) {
			end = in.expiry
		}
		if end >= 0 && end <= max(begin, f) {
			continue
		}
		key := in.modKey + "-e" + strconv.Itoa(i)
		value := fx.value * float64(in.stacks)
		add := func() {
			// enemy mods ignore expiry -1 (pkg/enemy only counts Expiry() > F), so a permanent
			// debuff gets a duration longer than any run
			dur := permanentEnemyDur
			if end >= 0 {
				dur = end - in.c.F
				if dur <= 0 {
					return
				}
			}
			switch fx.kind {
			case effEnemyDef:
				e.AddDefMod(info.DefMod{Base: modifier.NewBase(key, dur), Value: value})
			case effEnemyRes:
				for _, ele := range fx.elements {
					e.AddResistMod(info.ResistMod{Base: modifier.NewBase(key+"-"+ele.String(), dur), Ele: ele, Value: value})
				}
			}
		}
		if begin <= f {
			add()
			continue
		}
		gen := in.gen
		in.c.Tasks.Add(func() {
			if in.gen == gen {
				add()
			}
		}, begin-f)
	}
}
