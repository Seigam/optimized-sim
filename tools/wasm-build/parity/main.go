// Parity check between two gcsim builds: runs a config with seeds 1..N one after the other and
// prints the mean DPS plus a hash over every per-iteration summary (as JSON, so map order does
// not matter). Built twice by parity.mjs: against gcsim-main (go.upstream.mod) and against
// engine/ (go.mod). Equal output means the fork behaves exactly like upstream for that config.
package main

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"
	"strconv"

	"github.com/genshinsim/gcsim/pkg/agg"
	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/gcs/eval"
	"github.com/genshinsim/gcsim/pkg/simulation"
	"github.com/genshinsim/gcsim/pkg/simulator"
)

func main() {
	if len(os.Args) != 3 {
		fmt.Fprintln(os.Stderr, "usage: parity <config> <iterations>")
		os.Exit(2)
	}
	data, err := os.ReadFile(os.Args[1])
	if err != nil {
		fail(err)
	}
	n, err := strconv.Atoi(os.Args[2])
	if err != nil || n < 1 {
		fail(fmt.Errorf("bad iteration count %q", os.Args[2]))
	}
	file := ast.NewFile()
	simcfg, gcsl, err := simulator.Parse(file, string(data))
	if err != nil {
		fail(err)
	}
	h := sha256.New()
	sum := 0.0
	for seed := 1; seed <= n; seed++ {
		cpy := simcfg.Copy()
		core, err := simulation.NewCore(int64(seed), false, cpy)
		if err != nil {
			fail(err)
		}
		ev, err := eval.NewEvaluator(file, gcsl.Copy(), core)
		if err != nil {
			fail(err)
		}
		sim, err := simulation.New(cpy, ev, core)
		if err != nil {
			fail(err)
		}
		res, err := sim.Run()
		if err != nil {
			fail(err)
		}
		s := agg.Summarize(&res)
		b, err := json.Marshal(s)
		if err != nil {
			fail(err)
		}
		h.Write(b)
		sum += res.DPS
	}
	fmt.Printf("iterations=%d mean_dps=%.9f summary_sha256=%x\n", n, sum/float64(n), h.Sum(nil)[:16])
}

func fail(err error) {
	fmt.Fprintln(os.Stderr, err)
	os.Exit(1)
}
