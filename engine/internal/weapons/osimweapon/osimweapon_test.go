package osimweapon_test

import (
	"slices"
	"testing"

	"github.com/genshinsim/gcsim/internal/weapons/osimweapon"
	"github.com/genshinsim/gcsim/pkg/catalog"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/shortcut"
)

func TestReservedKeys(t *testing.T) {
	names := []string{"osimweaponsword", "osimweaponclaymore", "osimweaponpolearm", "osimweaponbow", "osimweaponcatalyst"}
	for i, k := range osimweapon.Keys {
		if k.String() != names[i] {
			t.Errorf("key %v: %v, want %v", i, k, names[i])
		}
		if back, err := keys.WeaponString(names[i]); err != nil || back != k {
			t.Errorf("WeaponString(%v) = %v %v", names[i], back, err)
		}
		if shortcut.WeaponNameToKey[names[i]] != k {
			t.Errorf("%v: no config name", names[i])
		}
		if !osimweapon.IsReserved(k) || osimweapon.TypeOf(k) != osimweapon.Types[i] {
			t.Errorf("%v: reserved %v type %q", k, osimweapon.IsReserved(k), osimweapon.TypeOf(k))
		}
		got, ok := osimweapon.KeyOf(osimweapon.Types[i])
		if !ok || got != k {
			t.Errorf("KeyOf(%v) = %v %v", osimweapon.Types[i], got, ok)
		}
		// the catalog entry exists and contributes nothing at any level
		data := catalog.WeaponMap[k]
		if data == nil || data.BaseStats == nil || data.Rarity != 5 {
			t.Fatalf("%v: catalog entry %v", k, data)
		}
		for _, lvl := range [][2]int{{1, 20}, {70, 70}, {90, 90}} {
			st, err := character.WeaponBaseStat(info.WeaponProfile{Key: k, Level: lvl[0], MaxLevel: lvl[1]}, data)
			if err != nil {
				t.Fatal(err)
			}
			if slices.ContainsFunc(st, func(v float64) bool { return v != 0 }) {
				t.Errorf("%v at %v: catalog weapon stats %v", k, lvl, st)
			}
		}
	}
	if keys.InvalidWeapon != keys.OsimWeaponCatalyst+1 {
		t.Error("the reserved keys must be the last ones before InvalidWeapon")
	}
	if k, ok := osimweapon.KeyOf(" Catalyst "); !ok || k != keys.OsimWeaponCatalyst {
		t.Errorf("KeyOf is not case/space insensitive: %v %v", k, ok)
	}
	for _, bad := range []string{"", "spear", "dagger"} {
		if _, ok := osimweapon.KeyOf(bad); ok {
			t.Errorf("KeyOf(%q) accepted", bad)
		}
	}
	if osimweapon.IsReserved(keys.DullBlade) || osimweapon.IsReserved(keys.NoWeapon) {
		t.Error("a real weapon is reserved")
	}
}

func TestRegistry(t *testing.T) {
	defer osimweapon.Reset()
	osimweapon.Install(map[keys.Char]*osimweapon.Entry{
		keys.Xingqiu: {Key: keys.OsimWeaponSword, BaseATK: 500, Sub: attributes.ER, SubValue: 0.3},
		keys.Bennett: {Key: keys.OsimWeaponSword, BaseATK: 600},
		keys.Fischl:  nil, // ignored
	})
	if got := osimweapon.Info(); !slices.Equal(got, []string{"bennett", "xingqiu"}) {
		t.Errorf("info %v", got)
	}
	if e := osimweapon.Registered(keys.Xingqiu); e == nil || e.BaseATK != 500 {
		t.Errorf("xingqiu: %+v", e)
	}
	osimweapon.Reset()
	if got := osimweapon.Info(); len(got) != 0 || osimweapon.Registered(keys.Bennett) != nil {
		t.Errorf("after reset: %v", got)
	}
}
