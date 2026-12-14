package pingmo

import (
	tmpl "github.com/genshinsim/gcsim/internal/template/character"
	"github.com/genshinsim/gcsim/internal/template/enlightenment"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
)

// Pingmo (GI 7.4 beta, 5* Hydro polearm, Liyue). Written here from the v7.3.50 beta data
// (docs/beta/pingmo-7.3.50.md); every frame, hitbox, particle count and several mechanics are
// estimates, listed in config.yml.
type char struct {
	*tmpl.Character

	// Sub-Space realm (Creation; Epiphany after the burst). Frames are absolute (Core.F); the realm
	// follows the active character and is not affected by Pingmo's hitlag.
	realmSrc       int // id of the current realm (stale enigma tickers / expiry checks compare it)
	realmExpiry    int // first frame without the realm
	epiphanyExpiry int // first frame without Epiphany (the realm can outlast it)
	zitherSrc      int // id of the current Arbored Zithersong ticker
	enigmas        int // Enigmas waiting to manifest (Lake Lotus / Mountain Pavilion)
	// frame of the last manifestation of each scenery type (A4)
	lastManifest [manifestTypes]int

	// A1: other Liyue party members (max 2)
	a1Stacks int

	// C6: Normal Attack hits left with the additional DMG
	c6Hits int

	c1Buff []float64
	gaBuff []float64
	c6Buff []float64
}

func NewChar(s *core.Core, w *character.CharWrapper, _ info.CharacterProfile) error {
	c := char{}
	c.Character = tmpl.NewWithWrapper(s, w)

	c.EnergyMax = 55
	c.NormalHitNum = normalHitNum
	c.SkillCon = 3
	c.BurstCon = 5

	c.realmSrc = 0
	c.realmExpiry = -1
	c.epiphanyExpiry = -1
	for i := range c.lastManifest {
		c.lastManifest[i] = -1 << 30
	}

	w.Character = &c

	return nil
}

func (c *char) Init() error {
	enlightenment.Init(c.Core)
	c.a1Init()
	c.enigmaTriggers()
	c.cleansingHook()
	c.grandAccordInit()
	c.a4Init()
	c.c1Init()
	c.c6Init()
	return nil
}

func (c *char) Condition(fields []string) (any, error) {
	switch fields[0] {
	case "realm":
		switch {
		case c.epiphanyActive():
			return 2, nil
		case c.realmActive():
			return 1, nil
		default:
			return 0, nil
		}
	case "enigmas":
		if !c.realmActive() {
			return 0, nil
		}
		return c.enigmas, nil
	case "cleansing":
		return cleansingStacks(c.CharWrapper), nil
	case "panorama":
		return c.StatusDuration(panoramaKey), nil
	case "lake-lotus-cd":
		return c.StatusDuration(manifestCDKeys[lakeLotus]), nil
	case "mountain-pavilion-cd":
		return c.StatusDuration(manifestCDKeys[mountainPavilion]), nil
	case "liyue-stacks":
		return c.a1Stacks, nil
	case "c6-hits":
		if !c.c6Active() {
			return 0, nil
		}
		return c.c6Hits, nil
	default:
		return c.Character.Condition(fields)
	}
}

func (c *char) logEvent(msg string) glog.Event {
	return c.Core.Log.NewEvent(msg, glog.LogCharacterEvent, c.Index())
}
