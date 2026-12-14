package osim_test

// Character corrections: betaKit (≥ 0.6.0) and osimInfo's beta kit fields.

import (
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/osim"
	"github.com/genshinsim/gcsim/pkg/simulation"
	"github.com/genshinsim/gcsim/pkg/simulator"
)

// keqingKitCfg: Keqing (char line from the "script", params as given) with Pingmo for Accord.
func keqingKitCfg(keqingParams string) string {
	return `
keqing char lvl=90/90 cons=2 talent=9,9,9` + keqingParams + `;
keqing add weapon="dullblade" refine=1 lvl=90/90;
keqing add stats atk=300 cr=0.5 cd=1;
pingmo char lvl=90/90 cons=0 talent=9,9,9;
pingmo add weapon="dullblade" refine=1 lvl=90/90;
fischl char lvl=90/90 cons=6 talent=9,9,9;
fischl add weapon="dullblade" refine=1 lvl=90/90;
bennett char lvl=90/90 cons=1 talent=9,9,9;
bennett add weapon="dullblade" refine=1 lvl=90/90;
target lvl=100 resist=0.1 pos=0,2.4 radius=1;
energy every interval=480,720 amount=1;
options iteration=1 duration=40 swap_delay=12;
active keqing;
while 1 { pingmo skill; fischl skill; keqing skill, attack, charge, skill, burst, attack, charge, attack, charge; bennett burst, skill; }
`
}

func keqingBeta(t *testing.T, c *core.Core) any {
	t.Helper()
	v, err := charByKey(t, c, keys.Keqing).Character.Condition([]string{"beta"})
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func TestBetaKitCorrection(t *testing.T) {
	defer osim.Reset()
	cfg := keqingKitCfg("")
	if v := keqingBeta(t, newCore(t, cfg)); v != 0 {
		t.Fatalf("live kit expected without a correction, .keqing.beta = %v", v)
	}
	live := totalDamage(t, cfg, 7)
	explicit := totalDamage(t, keqingKitCfg(" +params=[beta=1]"), 7)
	if explicit == live {
		t.Fatalf("beta=1 did not change the result (%v)", live)
	}

	// betaKit: false changes nothing
	registerCorrections(t, `[{"character": "Keqing", "betaKit": false}]`)
	if v := keqingBeta(t, newCore(t, cfg)); v != 0 || totalDamage(t, cfg, 7) != live {
		t.Fatalf("betaKit false: .keqing.beta %v", v)
	}

	// betaKit: true switches a script char line without params to the beta kit, exactly like beta=1
	registerCorrections(t, `[{"character": "Keqing", "betaKit": true}]`)
	if v := keqingBeta(t, newCore(t, cfg)); v != 1 {
		t.Fatalf("betaKit true: .keqing.beta = %v", v)
	}
	if got := totalDamage(t, cfg, 7); got != explicit {
		t.Fatalf("betaKit true: total %v, want %v (as +params=[beta=1])", got, explicit)
	}
	// the correction wins over an explicit beta=0; other params are kept
	if v := keqingBeta(t, newCore(t, keqingKitCfg(" +params=[beta=0]"))); v != 1 {
		t.Fatalf("betaKit true with beta=0 on the line: .keqing.beta = %v", v)
	}
	// the parsed config's params are not modified (shared by every run of the config)
	simcfg, _, err := simulator.Parse(ast.NewFile(), keqingKitCfg(" +params=[start_energy=10]"))
	if err != nil {
		t.Fatal(err)
	}
	c := newCoreFrom(t, simcfg)
	if v := keqingBeta(t, c); v != 1 || charByKey(t, c, keys.Keqing).Energy != 10 {
		t.Fatalf("beta %v, start energy %v", v, charByKey(t, c, keys.Keqing).Energy)
	}
	for _, ch := range simcfg.Characters {
		if _, ok := ch.Params["beta"]; ok {
			t.Fatalf("%v: the parsed profile got the beta param: %v", ch.Base.Key, ch.Params)
		}
	}

	inf := osim.GetInfo()
	if !slices.Equal(inf.BetaKitsOn, []string{"keqing"}) || !slices.Equal(inf.Corrected, []string{"keqing"}) {
		t.Errorf("info: betaKitsOn %v corrected %v", inf.BetaKitsOn, inf.Corrected)
	}

	// registration replaces it: back to live
	osim.Reset()
	if v := keqingBeta(t, newCore(t, cfg)); v != 0 || totalDamage(t, cfg, 7) != live {
		t.Fatalf("after reset: .keqing.beta %v", v)
	}
	if inf := osim.GetInfo(); len(inf.BetaKitsOn) != 0 || inf.BetaKitsOn == nil {
		t.Errorf("betaKitsOn after reset: %#v", inf.BetaKitsOn)
	}
}

func TestBetaKitErrors(t *testing.T) {
	defer osim.Reset()
	err := osim.RegisterJSON([]byte(`{"corrections": [
		{"character": "Bennett", "betaKit": true},
		{"character": "TravelerElectro", "betaKit": true},
		{"character": "keqing", "betaKit": true, "energyCost": 40}
	]}`))
	var ce *osim.ContentError
	if !errors.As(err, &ce) || len(ce.Items) != 2 {
		t.Fatalf("expected 2 items, got %v", err)
	}
	if it := ce.Items[0]; it.Kind != "correction" || it.ID != "Bennett" || it.Message != "betaKit: bennett has no beta kit (beta kits: keqing)" {
		t.Errorf("item %+v", it)
	}
	if it := ce.Items[1]; it.ID != "TravelerElectro" || !strings.Contains(it.Message, "betaKit: aetherelectro has no beta kit") ||
		!strings.Contains(it.Message, "betaKit: lumineelectro has no beta kit") {
		t.Errorf("item %+v", it)
	}
	if inf := osim.GetInfo(); len(inf.BetaKitsOn) != 0 {
		t.Errorf("something was registered: %v", inf.BetaKitsOn)
	}

	// an unknown beta param value is a run error
	_, err = runSeed(keqingKitCfg(" +params=[beta=2]"), 1)
	if err == nil || !strings.Contains(err.Error(), "keqing: unknown beta kit beta=2 (beta=1 selects the beta kit, 0 the live kit)") {
		t.Errorf("beta=2: %v", err)
	}
}

func TestInfoBetaKits(t *testing.T) {
	defer osim.Reset()
	inf := osim.GetInfo()
	if len(inf.BetaKits) != 1 || inf.BetaKits["keqing"].Label != "GI 7.4 beta (v7.3.50)" {
		t.Errorf("betaKits %+v", inf.BetaKits)
	}
	if inf.BetaKitsOn == nil || len(inf.BetaKitsOn) != 0 {
		t.Errorf("betaKitsOn %#v", inf.BetaKitsOn)
	}
	js := osim.InfoJSON()
	if !strings.Contains(js, `"betaKits":{"keqing":{"label":"GI 7.4 beta (v7.3.50)"}}`) || !strings.Contains(js, `"betaKitsOn":[]`) {
		t.Errorf("info JSON: %v", js)
	}
}

// newCoreFrom is newCore for an already parsed config.
func newCoreFrom(t *testing.T, simcfg *info.ActionList) *core.Core {
	t.Helper()
	c, err := simulation.NewCore(1, false, simcfg)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := simulation.New(simcfg, nil, c); err != nil {
		t.Fatal(err)
	}
	return c
}
