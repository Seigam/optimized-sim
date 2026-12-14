// Package osimgeneric is optimized-sim's generic character: one implementation that runs on
// data (talent multipliers, frames, particles, energy) registered at runtime, so the Workshop's
// custom characters can be simulated without code.
//
// gcsim character keys are a compile-time enum, so a fixed set of keys is reserved for this
// module (keys.OsimCustom1 … keys.OsimCustom4, written osimcustom1 … osimcustom4 in configs).
// pkg/osim turns the Workshop JSON into a Definition and calls Register for a slot before the
// config is parsed. Unregistered slots run a placeholder definition, unless Strict is set (the
// WASM build sets it), in which case using an unregistered slot is an error.
package osimgeneric

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
)

// Keys lists the reserved character keys, slot 1 first.
var Keys = []keys.Char{keys.OsimCustom1, keys.OsimCustom2, keys.OsimCustom3, keys.OsimCustom4}

// Slots is the number of reserved custom character keys.
const Slots = 4

// ScalingStat is the stat a talent multiplier scales with.
type ScalingStat int

const (
	ScaleATK ScalingStat = iota
	ScaleHP
	ScaleDEF
	ScaleEM
)

// Scaling is one stat term of a hit: values are multipliers (1.2 = 120%) for talent levels 1–15.
type Scaling struct {
	Stat   ScalingStat
	Values []float64
}

// At returns the multiplier for a 0-based talent index, clamped to the table.
func (s Scaling) At(idx int) float64 {
	if len(s.Values) == 0 {
		return 0
	}
	if idx < 0 {
		idx = 0
	}
	if idx >= len(s.Values) {
		idx = len(s.Values) - 1
	}
	return s.Values[idx]
}

// Hit is one damage instance of an action.
type Hit struct {
	Name       string
	Element    attributes.Element
	Scaling    []Scaling // the first term is the main multiplier; the others are added as flat damage
	ICDTag     attacks.ICDTag
	ICDGroup   attacks.ICDGroup
	StrikeType attacks.StrikeType
	Durability info.Durability
	// HitFrame is when the hit lands, in frames after the action starts; -1 = take it from the
	// template character, else a default.
	HitFrame int
	// Count repeats the hit Count times (>= 1), Interval frames apart (damage over time).
	Count    int
	Interval int
	// Radius of the circle hitbox around the primary target; 0 = default for the action.
	Radius float64
}

// Frames are total animation lengths given by the user, in frames; 0 = not given.
type Frames struct {
	Attack int // each normal attack step
	Charge int // charged attack (aimed shot for bows)
	Plunge int // low and high plunge
	Skill  int
	Burst  int
	Dash   int
	Jump   int
}

// Definition is a custom character as registered by pkg/osim.
type Definition struct {
	ID       string // Workshop id, for logs
	Name     string // display name, for logs
	Element  attributes.Element
	Weapon   info.WeaponClass
	Rarity   int       // 4 or 5
	Template keys.Char // keys.NoChar: none

	// level 90/90 base stats, ascension included
	BaseHP, BaseATK, BaseDEF float64
	AscStat                  attributes.Stat // attributes.NoStat: none
	AscValue                 float64         // gcsim units (0.192 = 19.2%, EM as is)

	Normal          [][]Hit // one entry per normal attack step
	Charged         []Hit
	PlungeLow       []Hit
	PlungeHigh      []Hit
	PlungeCollision []Hit
	Skill           []Hit
	Burst           []Hit

	Frames Frames

	ParticleCount   float64 // per skill cast; fractions are rounded up with that probability
	ParticleElement attributes.Element
	EnergyCost      float64
	SkillCD         int // frames
	BurstCD         int // frames

	// Passives lists Workshop buff ids applied when the character is initialized: A1/A4 always,
	// C1–C6 from that constellation on.
	Passives []Passive
}

// Passive links a passive or constellation to a registered buff.
type Passive struct {
	Key    string // A1, A4, C1 … C6
	BuffID string
}

// MinCons returns the constellation a passive needs (0 for ascension passives).
func (p Passive) MinCons() int {
	if len(p.Key) == 2 && (p.Key[0] == 'C' || p.Key[0] == 'c') && p.Key[1] >= '1' && p.Key[1] <= '6' {
		return int(p.Key[1] - '0')
	}
	return 0
}

// Placeholder is the definition unregistered slots run with outside strict mode (Go tests):
// a 4-star anemo sword user with plain multipliers.
func Placeholder() *Definition {
	flat := func(v float64) []Scaling {
		vals := make([]float64, 15)
		for i := range vals {
			vals[i] = v * (1 + 0.075*float64(i))
		}
		return []Scaling{{Stat: ScaleATK, Values: vals}}
	}
	hit := func(name string, ele attributes.Element, v float64, icd attacks.ICDTag) Hit {
		return Hit{Name: name, Element: ele, Scaling: flat(v), ICDTag: icd, Durability: 25, HitFrame: -1, Count: 1}
	}
	return &Definition{
		ID:       "placeholder",
		Name:     "Placeholder",
		Element:  attributes.Anemo,
		Weapon:   info.WeaponClassSword,
		Rarity:   4,
		Template: keys.NoChar,
		BaseHP:   10000, BaseATK: 230, BaseDEF: 600,
		AscStat: attributes.ATKP, AscValue: 0.24,
		Normal: [][]Hit{
			{hit("1-Hit DMG", attributes.Physical, 0.45, attacks.ICDTagNormalAttack)},
			{hit("2-Hit DMG", attributes.Physical, 0.45, attacks.ICDTagNormalAttack)},
			{hit("3-Hit DMG", attributes.Physical, 0.55, attacks.ICDTagNormalAttack)},
			{hit("4-Hit DMG", attributes.Physical, 0.65, attacks.ICDTagNormalAttack)},
		},
		Charged:         []Hit{hit("Charged Attack DMG", attributes.Physical, 1.2, attacks.ICDTagExtraAttack)},
		PlungeCollision: []Hit{hit("Plunge DMG", attributes.Physical, 0.64, attacks.ICDTagNone)},
		PlungeLow:       []Hit{hit("Low Plunge DMG", attributes.Physical, 1.28, attacks.ICDTagNone)},
		PlungeHigh:      []Hit{hit("High Plunge DMG", attributes.Physical, 1.6, attacks.ICDTagNone)},
		Skill:           []Hit{hit("Skill DMG", attributes.Anemo, 2.0, attacks.ICDTagElementalArt)},
		Burst:           []Hit{hit("Burst DMG", attributes.Anemo, 4.0, attacks.ICDTagElementalBurst)},
		ParticleCount:   3,
		ParticleElement: attributes.Anemo,
		EnergyCost:      60,
		SkillCD:         10 * 60,
		BurstCD:         15 * 60,
	}
}
