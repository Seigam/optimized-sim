package osim

import (
	"fmt"
	"strings"

	"github.com/genshinsim/gcsim/internal/characters/osimgeneric"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/shortcut"
)

// charRef is a resolved character reference. A reference can name several keys (GO's
// "TravelerAnemo" is aetheranemo or lumineanemo, whichever is on the team).
type charRef struct {
	raw  string
	self bool
	keys []keys.Char
}

func normalizeName(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// resolveCharRef accepts, in order: "self" (the owner of a passive), a custom character's
// Workshop id or name (registered in the same content), a gcsim key or alias ("raiden",
// "raidenshogun", "osimcustom1"), or a GO CharacterKey ("RaidenShogun", "TravelerAnemo").
func resolveCharRef(raw string, custom map[string]keys.Char) (charRef, error) {
	r := charRef{raw: raw}
	if strings.EqualFold(strings.TrimSpace(raw), "self") {
		r.self = true
		return r, nil
	}
	if k, ok := custom[raw]; ok {
		r.keys = []keys.Char{k}
		return r, nil
	}
	n := normalizeName(raw)
	if n == "" {
		return r, fmt.Errorf("empty character reference")
	}
	if k, ok := custom[n]; ok {
		r.keys = []keys.Char{k}
		return r, nil
	}
	// GO travelers: TravelerAnemo, TravelerAnemoF, TravelerAnemoM … = aether and lumine. Checked
	// before the gcsim aliases: gcsim's "traveleranemo" alias means lumineanemo only.
	if rest, ok := strings.CutPrefix(n, "traveler"); ok {
		rest = strings.TrimSuffix(strings.TrimSuffix(rest, "f"), "m")
		a, okA := shortcut.CharNameToKey["aether"+rest]
		l, okL := shortcut.CharNameToKey["lumine"+rest]
		if okA && okL {
			r.keys = []keys.Char{a, l}
			return r, nil
		}
	}
	if k, ok := shortcut.CharNameToKey[n]; ok {
		r.keys = []keys.Char{k}
		return r, nil
	}
	return r, fmt.Errorf("unknown character %q", raw)
}

// regions maps a region name (normalized, TS Region) to the gcsim zones that count as it. Zibai
// (ZoneNodKraiZibai) is both Liyue and Nod-Krai, as in gcsim's own Liyue counts
// (internal/weapons/common/lithic.go).
var regions = map[string][]info.ZoneType{
	"mondstadt": {info.ZoneMondstadt},
	"liyue":     {info.ZoneLiyue, info.ZoneNodKraiZibai},
	"inazuma":   {info.ZoneInazuma},
	"sumeru":    {info.ZoneSumeru},
	"fontaine":  {info.ZoneFontaine},
	"natlan":    {info.ZoneNatlan},
	"nodkrai":   {info.ZoneNodKrai, info.ZoneNodKraiZibai},
	"snezhnaya": {info.ZoneSnezhnaya},
}

// regionNames lists the regions in TS order (allRegions), for error messages.
var regionNames = []string{"mondstadt", "liyue", "inazuma", "sumeru", "fontaine", "natlan", "nodkrai", "snezhnaya"}

// parseRegion accepts a region name, case- and punctuation-insensitive ("Liyue", "nodKrai",
// "nod-krai"), and returns its normalized form.
func parseRegion(s string) (string, error) {
	n := normalizeName(s)
	if _, ok := regions[n]; !ok {
		return "", fmt.Errorf("unknown region %q (%v)", s, strings.Join(regionNames, ", "))
	}
	return n, nil
}

// zoneInRegion reports whether a gcsim zone counts as the (normalized) region.
func zoneInRegion(z info.ZoneType, region string) bool {
	for _, x := range regions[region] {
		if x == z {
			return true
		}
	}
	return false
}

// inRegion reports whether a team member counts as the region. Custom characters have no
// region: they never match.
func inRegion(ch *character.CharWrapper, region string) bool {
	if osimgeneric.IsCustom(ch.Base.Key) {
		return false
	}
	return zoneInRegion(ch.CharZone, region)
}

// selector is a compiled Selector.
type selector struct {
	kind    string // all | active | any | self | element | character | region
	element attributes.Element
	char    charRef
	region  string // normalized region name
}

func compileSelector(s Selector, def string, custom map[string]keys.Char) (selector, error) {
	kind := strings.ToLower(strings.TrimSpace(s.Kind))
	if kind == "" {
		kind = def
	}
	out := selector{kind: kind}
	switch kind {
	case "all", "any", "active":
		return out, nil
	case "self":
		out.kind = "character"
		out.char = charRef{raw: "self", self: true}
		return out, nil
	case "element":
		e, err := ParseElement(s.Element)
		if err != nil || e == attributes.Physical {
			return out, fmt.Errorf("invalid element %q", s.Element)
		}
		out.element = e
		return out, nil
	case "character":
		ref, err := resolveCharRef(s.Character, custom)
		if err != nil {
			return out, err
		}
		out.char = ref
		return out, nil
	case "region":
		r, err := parseRegion(s.Region)
		if err != nil {
			return out, err
		}
		out.region = r
		return out, nil
	}
	return out, fmt.Errorf("invalid selector %q", s.Kind)
}
