package osim

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
)

// Content is the JSON document registerCustomContent takes. Buffs and characters are the
// Workshop objects as the TypeScript side stores them (unknown fields such as createdAt,
// source or notes are ignored).
type Content struct {
	// Version of the schema; 0 or 1.
	Version int `json:"version,omitempty"`
	// Buffs are CustomBuff objects: character, team and enemy scope, permanent or triggered.
	Buffs []Buff `json:"buffs,omitempty"`
	// Debuffs are CustomBuff objects whose scope is forced to "enemy" (a convenience; they can
	// also go in Buffs with scope "enemy").
	Debuffs []Buff `json:"debuffs,omitempty"`
	// Characters are CustomCharacter objects plus the slot (1-4) they run in.
	Characters []Character `json:"characters,omitempty"`
	// Corrections change characters the engine already implements (corrections.go).
	Corrections []Correction `json:"corrections,omitempty"`
	// Weapons are beta weapons, one entry per wielder (weapons.go).
	Weapons []Weapon `json:"weapons,omitempty"`
}

// ---------- Buff (CustomBuff) ----------

type Buff struct {
	ID        string   `json:"id"`
	Name      string   `json:"name,omitempty"`
	Kind      string   `json:"kind,omitempty"` // "buff"
	Version   int      `json:"version,omitempty"`
	Scope     string   `json:"scope"` // character | team | enemy
	AppliesTo Selector `json:"appliesTo"`
	Effects   []Effect `json:"effects"`
	Timing    Timing   `json:"timing"`
	// Requires: the buff does nothing for the whole run unless the team meets it (≥ 0.5.0).
	Requires *Requirement `json:"requires,omitempty"`
	// StackKey: buffs with the same key do not stack on a character; the most recent
	// (re)application wins (≥ 0.5.0).
	StackKey string `json:"stackKey,omitempty"`
}

// Requirement is the TS TeamRequirement: at least AtLeast team members (the owner included) of
// Region (≥ 0.5.0).
type Requirement struct {
	Region  string `json:"region"`
	AtLeast int    `json:"atLeast"`
}

type Effect struct {
	// Stat is a GO stat key (atk_, critRate_, electro_dmg_, enerRech_ …) or one of the special
	// keys (dmg_, def_shred_, res_shred_ …); see stats.go.
	Stat string `json:"stat"`
	// Value in GO units: percent stats as percent numbers (25 = 25%), flat stats as is.
	Value float64 `json:"value"`
	// Window limits the effect to [fromS, toS) seconds after the buff (re)starts.
	Window *Window `json:"window,omitempty"`
}

type Window struct {
	FromS float64 `json:"fromS"`
	ToS   float64 `json:"toS"`
}

type Timing struct {
	Kind      string   `json:"kind"` // permanent | triggered
	Trigger   *Trigger `json:"trigger,omitempty"`
	DurationS float64  `json:"durationS,omitempty"`
	CooldownS float64  `json:"cooldownS,omitempty"`
	MaxStacks int      `json:"maxStacks,omitempty"`
	Refresh   string   `json:"refresh,omitempty"` // reset | extend | ignore
	// RefreshOn (triggered buffs only, ≥ 0.5.0): while the buff is active, this trigger sets
	// its expiry to now + duration (no stack, cooldown ignored and not started).
	RefreshOn *Trigger `json:"refreshOn,omitempty"`
}

type Trigger struct {
	// Event: burst | skill | normal | charged | plunge | reaction | swap | damage
	Event    string   `json:"event"`
	By       Selector `json:"by"`
	Reaction string   `json:"reaction,omitempty"`
	// AlsoOn: further events that fire the same trigger with the same filters (≥ 0.5.0).
	AlsoOn []string `json:"alsoOn,omitempty"`
	// Move: normal | charged | plunging | skill | burst — only hits with that attack tag; only
	// when every event is damage or reaction (≥ 0.5.0). JSON: one move as a string, or (≥ 0.6.0)
	// an array of moves (a hit of any of them matches).
	Move Moves `json:"move,omitempty"`
}

// Moves is Trigger.move: a string (one move) or an array of strings in JSON. Empty = no filter.
type Moves []string

func (m *Moves) UnmarshalJSON(b []byte) error {
	b = bytes.TrimSpace(b)
	switch {
	case len(b) == 0 || bytes.Equal(b, []byte("null")):
		*m = nil
		return nil
	case b[0] == '"':
		var s string
		if err := json.Unmarshal(b, &s); err != nil {
			return err
		}
		if strings.TrimSpace(s) == "" {
			*m = nil
		} else {
			*m = Moves{s}
		}
		return nil
	}
	var list []string
	if err := json.Unmarshal(b, &list); err != nil {
		return errors.New("move must be a string or an array of strings")
	}
	*m = list
	return nil
}

func (m Moves) MarshalJSON() ([]byte, error) {
	if len(m) == 1 {
		return json.Marshal(m[0])
	}
	return json.Marshal([]string(m))
}

// Selector is the TS union 'all' | 'active' | 'any' | { element } | { character } | { region }.
// In JSON it is either a string or an object with exactly one of the three fields.
type Selector struct {
	Kind      string // all | active | any | self | element | character | region
	Element   string
	Character string
	Region    string // ≥ 0.5.0
}

func (s *Selector) UnmarshalJSON(b []byte) error {
	b = bytes.TrimSpace(b)
	if len(b) == 0 || bytes.Equal(b, []byte("null")) {
		*s = Selector{}
		return nil
	}
	if b[0] == '"' {
		var str string
		if err := json.Unmarshal(b, &str); err != nil {
			return err
		}
		*s = Selector{Kind: str}
		return nil
	}
	var obj struct {
		Element   *string `json:"element"`
		Character *string `json:"character"`
		Region    *string `json:"region"`
	}
	if err := json.Unmarshal(b, &obj); err != nil {
		return fmt.Errorf("selector must be a string or {element} / {character} / {region}: %w", err)
	}
	n := 0
	for _, f := range []*string{obj.Element, obj.Character, obj.Region} {
		if f != nil {
			n++
		}
	}
	switch {
	case n > 1:
		return errors.New("selector takes only one of element, character or region")
	case obj.Element != nil:
		*s = Selector{Kind: "element", Element: *obj.Element}
	case obj.Character != nil:
		*s = Selector{Kind: "character", Character: *obj.Character}
	case obj.Region != nil:
		*s = Selector{Kind: "region", Region: *obj.Region}
	default:
		return errors.New("selector object needs element, character or region")
	}
	return nil
}

func (s Selector) MarshalJSON() ([]byte, error) {
	switch s.Kind {
	case "element":
		return json.Marshal(map[string]string{"element": s.Element})
	case "character":
		return json.Marshal(map[string]string{"character": s.Character})
	case "region":
		return json.Marshal(map[string]string{"region": s.Region})
	}
	return json.Marshal(s.Kind)
}

// ---------- Character (CustomCharacter) ----------

type Character struct {
	// Slot 1-4: the character runs as osimcustom<slot> in configs. Required.
	Slot       int            `json:"slot"`
	ID         string         `json:"id"`
	Name       string         `json:"name,omitempty"`
	Kind       string         `json:"kind,omitempty"` // "character"
	Version    int            `json:"version,omitempty"`
	Base       CharBase       `json:"base"`
	Stats      CharStats      `json:"stats"`
	Talents    Talents        `json:"talents"`
	Passives   []Passive      `json:"passives,omitempty"`
	Simulation CharSimulation `json:"simulation"`
}

type CharBase struct {
	Element  string `json:"element"` // GO ElementKey: anemo geo electro hydro pyro cryo dendro
	Weapon   string `json:"weapon"`  // GO WeaponTypeKey: sword claymore polearm bow catalyst
	Rarity   int    `json:"rarity"`  // 4 | 5
	Template string `json:"template,omitempty"`
}

type CharStats struct {
	HP            float64  `json:"hp"`
	ATK           float64  `json:"atk"`
	DEF           float64  `json:"def"`
	AscensionStat StatPair `json:"ascensionStat"`
}

type StatPair struct {
	Key   string  `json:"key"`
	Value float64 `json:"value"`
}

type Talents struct {
	Normal  []Hit `json:"normal"`
	Charged []Hit `json:"charged"`
	Plunge  []Hit `json:"plunge"`
	Skill   []Hit `json:"skill"`
	Burst   []Hit `json:"burst"`
}

type Hit struct {
	Name     string       `json:"name"`
	Scaling  []HitScaling `json:"scaling"`
	Element  string       `json:"element,omitempty"` // Element incl. physical; default: see OSIM.md
	ICD      string       `json:"icd,omitempty"`
	HitFrame *float64     `json:"hitFrame,omitempty"`
	HitExt                // optional extension fields
}

// HitExt are optional fields the TypeScript CustomHit does not have (yet).
type HitExt struct {
	// Step groups normal attack hits into steps (1-based): hits with the same step land in the
	// same `attack`. Without it every normal hit is its own step.
	Step int `json:"step,omitempty"`
	// Count repeats the hit (damage over time) IntervalFrames apart.
	Count          int     `json:"count,omitempty"`
	IntervalFrames float64 `json:"intervalFrames,omitempty"`
	// Durability of the element application in gauge units ×100 (25 = 1U, 50 = 2U). Default 25.
	Durability *float64 `json:"durability,omitempty"`
	// Radius of the circle hitbox around the target.
	Radius float64 `json:"radius,omitempty"`
	// Plunge: low | high | collision (default: from the name).
	Plunge string `json:"plunge,omitempty"`
	// Strike: default | slash | blunt | pierce | spear (default: from weapon and talent).
	Strike string `json:"strike,omitempty"`
}

type HitScaling struct {
	Stat   string    `json:"stat"`   // atk | hp | def | em
	Values []float64 `json:"values"` // talent levels 1-15, fractions (1.2 = 120%)
}

type Passive struct {
	Key    string `json:"key"`
	Text   string `json:"text,omitempty"`
	BuffID string `json:"buffId,omitempty"`
}

type CharSimulation struct {
	Frames         map[string]float64 `json:"frames,omitempty"` // attack charge plunge skill burst dash jump
	Particles      Particles          `json:"particles"`
	BurstCost      float64            `json:"burstCost"`
	SkillCooldownS float64            `json:"skillCooldownS"`
	BurstCooldownS float64            `json:"burstCooldownS"`
}

type Particles struct {
	Skill   float64 `json:"skill"`
	Element string  `json:"element,omitempty"`
}

// ParseContent decodes the JSON. Unknown fields are ignored.
func ParseContent(data []byte) (*Content, error) {
	var c Content
	if len(bytes.TrimSpace(data)) == 0 {
		return &c, nil
	}
	if err := json.Unmarshal(data, &c); err != nil {
		return nil, fmt.Errorf("invalid custom content JSON: %w", err)
	}
	if c.Version > 1 {
		return nil, fmt.Errorf("custom content version %v is newer than this engine supports (1)", c.Version)
	}
	return &c, nil
}
