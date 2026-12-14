package main

// osim: optimized-sim extension (new file). Custom content for the native CLI comes from the
// OSIM_CONTENT environment variable (path to a registerCustomContent JSON document); it is
// registered before the config is parsed. The reserved keys osimcustom1..4 are errors unless
// their slot is registered, and the reserved weapon keys osimweapon* are errors unless a beta
// weapon is registered for the wielder.

import (
	"fmt"
	"os"

	"github.com/genshinsim/gcsim/internal/characters/osimgeneric"
	"github.com/genshinsim/gcsim/internal/weapons/osimweapon"
	"github.com/genshinsim/gcsim/pkg/osim"
)

func init() {
	osimgeneric.Strict = true
	osimweapon.Strict = true
	path := os.Getenv("OSIM_CONTENT")
	if path == "" {
		return
	}
	data, err := os.ReadFile(path)
	if err != nil {
		fmt.Fprintf(os.Stderr, "OSIM_CONTENT: %v\n", err)
		os.Exit(1)
	}
	if err := osim.RegisterJSON(data); err != nil {
		fmt.Fprintf(os.Stderr, "OSIM_CONTENT: %v\n", err)
		os.Exit(1)
	}
}
