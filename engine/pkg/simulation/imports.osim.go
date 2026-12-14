package simulation

// osim: optimized-sim extension (new file; no upstream file imports it). The generic custom
// character module registers the reserved keys osimcustom1..4 like any other character, the beta
// weapon module registers the reserved weapon keys osimweaponsword..osimweaponcatalyst like any
// other weapon, and pkg/osim adds the custom content registry and the osim_buff gcsl built-in.
import (
	_ "github.com/genshinsim/gcsim/internal/characters/osimgeneric"
	_ "github.com/genshinsim/gcsim/internal/weapons/osimweapon"
	_ "github.com/genshinsim/gcsim/pkg/osim"
)
