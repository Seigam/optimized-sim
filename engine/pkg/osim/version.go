// Package osim is the optimized-sim extension of gcsim: a runtime registry of custom content
// (Workshop buffs, enemy debuffs, custom characters, character corrections and beta weapons, sent
// as JSON), the osim_buff gcsl built-in that attaches registered buffs to a run, the glue that
// feeds custom characters to internal/characters/osimgeneric and beta weapons to
// internal/weapons/osimweapon, and the character correction hooks (base stats, ascension stat,
// talent tables via pkg/osim/tables, constellation switches, energy cost, beta kits via
// pkg/osim/betakit).
//
// The JSON schema mirrors packages/core/src/workshop.ts (CustomBuff, CustomCharacter,
// CharacterCorrection, the beta weapon's stats); see engine/OSIM.md for the contract the
// TypeScript side codes against.
package osim

// Version of the extension. tools/wasm-build reads it into version.json, bump it whenever the
// JSON schema, the WASM exports or the gcsl built-ins change.
//
// 0.7.0: the energy run (WASM export osimEnergySeeded, AttachEnergy, osimInfo energyRun: gcsim's
// "ER needed" calculation per iteration); 0.6.0: character beta kits (correction betaKit, the
// beta profile param, osimInfo betaKits / betaKitsOn, talents.json betaKit; first: Keqing's GI 7.4
// beta kit), buff effects energy and elemental_dmg_, trigger.move / refreshOn.move as an array;
// 0.5.0: buff region selector ({ region }), requires, stackKey, trigger alsoOn / move and
// timing.refreshOn; 0.4.0: beta weapons (Content.Weapons, the reserved osimweapon* keys); 0.3.0:
// mv_ and specialDmg_ buff effects; 0.2.0: character corrections.
const Version = "0.7.0"
