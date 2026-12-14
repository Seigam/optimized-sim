package osimgeneric

import (
	"math"

	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

// frameTable is what an action returns to the engine: the frame each next action can start
// at, the animation length and the earliest frame the next action can be queued.
type frameTable struct {
	next     [action.EndActionType]int
	anim     int
	canQueue int
}

// actionData is a resolved action: frames plus hits with final hit frames.
type actionData struct {
	frames frameTable
	hits   []Hit
}

func abilTable(anim int) frameTable {
	var t frameTable
	for i := range t.next {
		t.next[i] = anim
	}
	t.anim = anim
	t.canQueue = anim
	return t
}

// normalTable mirrors frames.InitNormalCancelSlice: skill, burst, dash, jump, swap and aim can
// cancel at the hitmark, everything else waits for the animation.
func normalTable(hitmark, anim int) frameTable {
	t := abilTable(anim)
	for _, a := range []action.Action{action.ActionAim, action.ActionSkill, action.ActionBurst, action.ActionDash, action.ActionJump, action.ActionSwap} {
		t.next[a] = hitmark
	}
	t.canQueue = hitmark
	return t
}

// fix keeps the invariants the engine and gcsim's frame tests rely on:
// canQueue <= next[a] <= anim for every action a.
func (t *frameTable) fix() {
	if t.anim < 1 {
		t.anim = 1
	}
	minNext := t.anim
	for i := range t.next {
		if t.next[i] < 1 {
			t.next[i] = 1
		}
		if t.next[i] > t.anim {
			t.next[i] = t.anim
		}
		if i != int(action.InvalidAction) && t.next[i] < minNext {
			minNext = t.next[i]
		}
	}
	t.next[action.InvalidAction] = t.anim
	if t.canQueue > minNext {
		t.canQueue = minNext
	}
	if t.canQueue < 1 {
		t.canQueue = 1
	}
}

func scaleFrame(v int, factor float64) int {
	return int(math.Round(float64(v) * factor))
}

// scaled returns the table stretched so its animation is anim frames long.
func (t frameTable) scaled(anim int) frameTable {
	if anim <= 0 || t.anim <= 0 || anim == t.anim {
		return t
	}
	f := float64(anim) / float64(t.anim)
	out := t
	for i := range out.next {
		out.next[i] = scaleFrame(t.next[i], f)
	}
	out.anim = anim
	out.canQueue = scaleFrame(t.canQueue, f)
	out.fix()
	return out
}

// baseFrames are the defaults used when there is no template character (or it could not be
// probed): rough averages of real characters of each weapon type.
type baseFrames struct {
	normalHit, normalAnim, lastAnim int
	chargeHit, chargeAnim           int
}

func defaultsFor(w info.WeaponClass) baseFrames {
	switch w {
	case info.WeaponClassClaymore:
		return baseFrames{normalHit: 26, normalAnim: 48, lastAnim: 80, chargeHit: 40, chargeAnim: 70}
	case info.WeaponClassSpear:
		return baseFrames{normalHit: 12, normalAnim: 26, lastAnim: 60, chargeHit: 24, chargeAnim: 55}
	case info.WeaponClassBow:
		// bows: "charge" is the fully charged aimed shot
		return baseFrames{normalHit: 14, normalAnim: 24, lastAnim: 55, chargeHit: 86, chargeAnim: 94}
	case info.WeaponClassCatalyst:
		return baseFrames{normalHit: 16, normalAnim: 34, lastAnim: 60, chargeHit: 40, chargeAnim: 60}
	default: // sword
		return baseFrames{normalHit: 13, normalAnim: 28, lastAnim: 55, chargeHit: 22, chargeAnim: 50}
	}
}

func defaultNormal(w info.WeaponClass, step, steps int) actionData {
	d := defaultsFor(w)
	anim := d.normalAnim
	if step == steps-1 {
		anim = d.lastAnim
	}
	t := normalTable(d.normalHit, anim)
	t.next[action.ActionCharge] = min(anim, d.normalAnim)
	t.fix()
	return actionData{frames: t, hits: nil}
}

func defaultCharge(w info.WeaponClass) actionData {
	d := defaultsFor(w)
	t := abilTable(d.chargeAnim)
	if w != info.WeaponClassBow {
		t.next[action.ActionDash] = d.chargeHit
		t.next[action.ActionJump] = d.chargeHit
	}
	t.canQueue = d.chargeHit
	t.fix()
	return actionData{frames: t}
}

func defaultPlunge() actionData {
	t := abilTable(77)
	t.next[action.ActionAttack] = 59
	t.next[action.ActionSkill] = 59
	t.next[action.ActionBurst] = 58
	t.next[action.ActionDash] = 75
	t.next[action.ActionWalk] = 74
	t.next[action.ActionSwap] = 62
	t.canQueue = 58
	t.fix()
	return actionData{frames: t}
}

func defaultSkill() actionData {
	t := abilTable(40)
	t.next[action.ActionDash] = 22
	t.next[action.ActionJump] = 22
	t.next[action.ActionSwap] = 38
	t.canQueue = 22
	t.fix()
	return actionData{frames: t}
}

func defaultBurst() actionData {
	t := abilTable(100)
	t.next[action.ActionSwap] = 98
	t.canQueue = 98
	t.fix()
	return actionData{frames: t}
}

// default hit frame of the i-th hit when neither the user nor the template gives one
func defaultHitFrame(group string, t frameTable, i int) int {
	switch group {
	case "normal":
		return t.canQueue + i*6
	case "charge":
		return t.canQueue + i*8
	case "plunge":
		return max(1, t.canQueue-13) + i*6
	case "skill":
		return max(1, t.anim/2) + i*12
	default: // burst
		return max(1, t.anim*3/5) + i*12
	}
}
