package osimgeneric

import (
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/model"
)

// test-only accessors for the external test package

type FrameView struct {
	Next      [action.EndActionType]int
	Anim      int
	CanQueue  int
	HitFrames []int
}

func view(d *actionData) FrameView {
	v := FrameView{Next: d.frames.next, Anim: d.frames.anim, CanQueue: d.frames.canQueue}
	for _, h := range d.hits {
		v.HitFrames = append(v.HitFrames, h.HitFrame)
	}
	return v
}

func (r *resolved) NormalView(i int) FrameView { return view(&r.normal[i]) }
func (r *resolved) ChargeView() FrameView      { return view(&r.charge) }
func (r *resolved) LowView() FrameView         { return view(&r.low) }
func (r *resolved) SkillView() FrameView       { return view(&r.skill) }
func (r *resolved) BurstView() FrameView       { return view(&r.burst) }
func (r *resolved) Avatar() *model.AvatarData  { return r.avatar }
func (r *resolved) ProbeError() string         { return r.probeError }
func (r *resolved) Steps() int                 { return len(r.normal) }

func Lookup(slot int) (*resolved, error) { return lookup(Keys[slot-1]) }
