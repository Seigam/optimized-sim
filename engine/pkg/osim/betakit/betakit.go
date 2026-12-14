// Package betakit lists the characters whose package also implements a beta kit (osim, ≥ 0.6.0):
// a reworked kit from a game beta that runs instead of the live kit when the character profile has
// the param `beta=1` (`+params=[beta=1]` on the `char` line, or a character correction with
// `betaKit: true`, engine/OSIM.md §5.5). The live kit stays the default.
//
// Character packages register themselves from an init function with a string literal label:
//
//	func init() { betakit.Register(keys.Keqing, "GI 7.4 beta (v7.3.50)") }
//
// tools/engine-tables/generate.mjs reads that call (same form) for talents.json. The registry is
// written only during package initialisation and read-only afterwards. Depends only on
// pkg/core/keys, so character packages can import it.
package betakit

import (
	"fmt"
	"sort"

	"github.com/genshinsim/gcsim/pkg/core/keys"
)

// Param is the character profile param that selects the beta kit (1 = beta kit, 0 or missing =
// live kit).
const Param = "beta"

var labels = map[keys.Char]string{}

// Register declares that the character key k has a beta kit. Call it from a package init only.
func Register(k keys.Char, label string) {
	if _, dup := labels[k]; dup {
		panic(fmt.Sprintf("betakit: %v registered twice", k))
	}
	labels[k] = label
}

// Label returns the label of k's beta kit and whether it has one.
func Label(k keys.Char) (string, bool) {
	l, ok := labels[k]
	return l, ok
}

// Keys returns the characters with a beta kit, sorted by gcsim key.
func Keys() []keys.Char {
	out := make([]keys.Char, 0, len(labels))
	for k := range labels {
		out = append(out, k)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].String() < out[j].String() })
	return out
}

// Selected reads the beta param of a character profile: false for 0 or missing, true for 1, an
// error for any other value. k is only used in the message.
func Selected(k keys.Char, params map[string]int) (bool, error) {
	v, ok := params[Param]
	switch {
	case !ok || v == 0:
		return false, nil
	case v == 1:
		return true, nil
	default:
		return false, fmt.Errorf("%v: unknown beta kit %v=%v (%v=1 selects the beta kit, 0 the live kit)", k, Param, v, Param)
	}
}
