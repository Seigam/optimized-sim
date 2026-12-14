//go:build !codeanalysis && js && wasm

package main

// osim: optimized-sim extension (new file). Adds four exports next to gcsim's own:
//
//	registerCustomContent(json: string) -> string   "" on success, else {"error", "items"?}
//	osimInfo() -> string                            JSON: version, builtins, buffs, slots, stat keys
//	simulateSeeded(seed: string) -> Uint8Array      simulate() with a fixed seed (decimal uint64)
//	osimEnergySeeded(seed: string, includeFirstBurst: boolean) -> string
//	                                                one energy iteration (burst energy ignored):
//	                                                {"characters": [{key, energyMax, er, erNeeded,
//	                                                additional, bursts}]} or {"error"} (0.7.0)
//
// See engine/OSIM.md for the call order.

import (
	"errors"
	"strconv"
	"syscall/js"

	"github.com/genshinsim/gcsim/internal/characters/osimgeneric"
	"github.com/genshinsim/gcsim/internal/weapons/osimweapon"
	"github.com/genshinsim/gcsim/pkg/agg"
	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/gcs/eval"
	"github.com/genshinsim/gcsim/pkg/gcs/parser"
	"github.com/genshinsim/gcsim/pkg/osim"
	"github.com/genshinsim/gcsim/pkg/simulation"
)

// positions of the current config, so runtime errors of simulateSeeded name the right line
// (simulate() uses an empty file and reports ln1:<byte offset>)
var (
	seededFile *ast.File
	seededCfg  string
)

func seededPositions() *ast.File {
	if seededFile == nil || seededCfg != cfg {
		f := ast.NewFile()
		if _, _, err := parser.New(f, cfg).Parse(); err != nil {
			f = ast.NewFile()
		}
		seededFile, seededCfg = f, cfg
	}
	return seededFile
}

func init() {
	// in the app an unregistered custom character slot or beta weapon is a mistake, not a placeholder
	osimgeneric.Strict = true
	osimweapon.Strict = true

	js.Global().Set("registerCustomContent", js.FuncOf(registerCustomContent))
	js.Global().Set("osimInfo", js.FuncOf(osimInfo))
	js.Global().Set("simulateSeeded", js.FuncOf(simulateSeeded))
	js.Global().Set("osimEnergySeeded", js.FuncOf(osimEnergySeeded))
}

// registerCustomContent(json: string) -> string
func registerCustomContent(this js.Value, args []js.Value) (out interface{}) {
	defer func() {
		if r := recover(); r != nil {
			out = errorRecover(r)
		}
	}()
	if len(args) < 1 || args[0].Type() != js.TypeString {
		return osim.ErrorJSON(errors.New("registerCustomContent expects one JSON string"))
	}
	if err := osim.RegisterJSON([]byte(args[0].String())); err != nil {
		return osim.ErrorJSON(err)
	}
	return ""
}

// osimInfo() -> string
func osimInfo(this js.Value, args []js.Value) (out interface{}) {
	defer func() {
		if r := recover(); r != nil {
			out = errorRecover(r)
		}
	}()
	return osim.InfoJSON()
}

// simulateSeeded(seed: string) -> js Uint8Array (msgpack agg.Summary), like simulate()
func simulateSeeded(this js.Value, args []js.Value) (out interface{}) {
	defer func() {
		if r := recover(); r != nil {
			out = errorRecover(r)
		}
	}()
	if simcfg == nil || gcsl == nil {
		return marshal(errors.New("simulateSeeded: call initializeWorker first"))
	}
	if len(args) < 1 {
		return marshal(errors.New("simulateSeeded expects a seed string"))
	}
	seed, err := strconv.ParseUint(args[0].String(), 10, 64)
	if err != nil {
		return marshal(errors.New("simulateSeeded: seed must be a decimal uint64 string"))
	}

	cpycfg := simcfg.Copy()
	program := gcsl.Copy()
	core, err := simulation.NewCore(int64(seed), false, cpycfg)
	if err != nil {
		return marshal(err)
	}
	ev, err := eval.NewEvaluator(seededPositions(), program, core)
	if err != nil {
		return marshal(err)
	}
	sim, err := simulation.New(cpycfg, ev, core)
	if err != nil {
		return marshal(err)
	}
	result, err := sim.Run()
	if err != nil {
		return marshal(err)
	}

	summary := agg.Summarize(&result)
	buffer, err = summary.MarshalMsg(buffer[:0])
	if err != nil {
		return marshal(err)
	}
	dst := js.Global().Get("Uint8Array").New(len(buffer))
	if n := js.CopyBytesToJS(dst, buffer); n != len(buffer) {
		return marshal(errors.New("BytesToJS: copied array was the incorrect size"))
	}
	return dst
}

// osimEnergySeeded(seed: string, includeFirstBurst: boolean) -> string (JSON)
//
// One iteration of the config from initializeWorker with burst energy ignored (gcsim's
// ignore_burst_energy option, set on a copy: simulate / simulateSeeded keep the config as written), with
// osim.AttachEnergy collecting the ER each character's bursts need (engine/OSIM.md, energy run).
func osimEnergySeeded(this js.Value, args []js.Value) (out interface{}) {
	defer func() {
		if r := recover(); r != nil {
			out = errorRecover(r)
		}
	}()
	if simcfg == nil || gcsl == nil {
		return marshal(errors.New("osimEnergySeeded: call initializeWorker first"))
	}
	if len(args) < 1 {
		return marshal(errors.New("osimEnergySeeded expects a seed string"))
	}
	seed, err := strconv.ParseUint(args[0].String(), 10, 64)
	if err != nil {
		return marshal(errors.New("osimEnergySeeded: seed must be a decimal uint64 string"))
	}
	includeFirst := len(args) > 1 && args[1].Truthy()

	cpycfg := simcfg.Copy()
	cpycfg.Settings.IgnoreBurstEnergy = true
	program := gcsl.Copy()
	core, err := simulation.NewCore(int64(seed), false, cpycfg)
	if err != nil {
		return marshal(err)
	}
	ev, err := eval.NewEvaluator(seededPositions(), program, core)
	if err != nil {
		return marshal(err)
	}
	sim, err := simulation.New(cpycfg, ev, core)
	if err != nil {
		return marshal(err)
	}
	col, err := osim.AttachEnergy(core, includeFirst)
	if err != nil {
		return marshal(err)
	}
	if _, err := sim.Run(); err != nil {
		return marshal(err)
	}
	return col.Result().JSON()
}
