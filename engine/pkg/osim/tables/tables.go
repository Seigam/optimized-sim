// Package tables is the registry of character talent multiplier tables for optimized-sim
// character corrections (engine/OSIM.md §5.5).
//
// Every character package has a generated zz_osim_tables.go (tools/engine-tables/generate.mjs)
// whose init registers a pointer to each multiplier table variable of the package's
// zz_<char>.dm.go (travelers: traveler/common/<element>/stats.go) under the character keys the
// package implements. pkg/osim writes corrected values into the tables in place, so code that
// holds a table (or a row of it) sees them, and restores the built-in values from a pristine copy.
//
// The package only depends on pkg/core/keys so character packages can import it.
package tables

import (
	"fmt"
	"math"
	"reflect"
	"sort"
	"sync"

	"github.com/genshinsim/gcsim/pkg/core/keys"
)

// Table is one registered multiplier table: a package variable of type []float64, [][]float64,
// [][][]float64 … (nested float64 slices, possibly ragged).
type Table struct {
	Name string
	Keys []keys.Char
	ptr  reflect.Value // pointer to the package variable
	// pristine copies of the leaves (innermost []float64), taken on first use
	pristine [][]float64
}

// Entry is what generated code passes to Register.
type Entry struct {
	name string
	ptr  reflect.Value
}

// T describes the table variable *p named name. p must point to nested float64 slices.
func T[S any](name string, p *S) Entry {
	v := reflect.ValueOf(p)
	if !isTable(v.Elem().Type()) {
		panic(fmt.Sprintf("osim tables: %v is %v, not a float64 table", name, v.Elem().Type()))
	}
	return Entry{name: name, ptr: v}
}

func isTable(t reflect.Type) bool {
	if t.Kind() != reflect.Slice {
		return false
	}
	e := t.Elem()
	if e.Kind() == reflect.Float64 {
		return true
	}
	return isTable(e)
}

var (
	mu       sync.Mutex
	byChar   = map[keys.Char]map[string]*Table{}
	all      []*Table
	pristine bool
)

// Register registers the tables of one character package under the keys it implements.
// Called from generated init functions.
func Register(chars []keys.Char, entries ...Entry) {
	mu.Lock()
	defer mu.Unlock()
	for _, e := range entries {
		t := &Table{Name: e.name, Keys: append([]keys.Char(nil), chars...), ptr: e.ptr}
		all = append(all, t)
		for _, k := range chars {
			m := byChar[k]
			if m == nil {
				m = map[string]*Table{}
				byChar[k] = m
			}
			if _, dup := m[e.name]; dup {
				panic(fmt.Sprintf("osim tables: %v registered twice for %v", e.name, k))
			}
			m[e.name] = t
		}
	}
}

// Lookup returns the table name of character k, or nil.
func Lookup(k keys.Char, name string) *Table {
	mu.Lock()
	defer mu.Unlock()
	return byChar[k][name]
}

// Names lists the table names of character k, sorted.
func Names(k keys.Char) []string {
	mu.Lock()
	defer mu.Unlock()
	out := make([]string, 0, len(byChar[k]))
	for n := range byChar[k] {
		out = append(out, n)
	}
	sort.Strings(out)
	return out
}

// Chars lists every character key with registered tables.
func Chars() []keys.Char {
	mu.Lock()
	defer mu.Unlock()
	out := make([]keys.Char, 0, len(byChar))
	for k := range byChar {
		out = append(out, k)
	}
	sort.Slice(out, func(i, j int) bool { return out[i] < out[j] })
	return out
}

// Count is the number of registered tables (a table shared by several keys counts once).
func Count() int {
	mu.Lock()
	defer mu.Unlock()
	return len(all)
}

// leaves appends the innermost []float64 slices of v (they share v's backing arrays).
func leaves(v reflect.Value, out [][]float64) [][]float64 {
	if v.Type().Elem().Kind() == reflect.Float64 {
		return append(out, v.Interface().([]float64))
	}
	for i := range v.Len() {
		out = leaves(v.Index(i), out)
	}
	return out
}

// Leaves are the table's innermost slices in row order; writing to them changes the table.
func (t *Table) Leaves() [][]float64 { return leaves(t.ptr.Elem(), nil) }

// Value is the table variable's current value ([]float64, [][]float64 …).
func (t *Table) Value() any { return t.ptr.Elem().Interface() }

// Shape is the largest length at each nesting level, e.g. [6 2 15] for normal attacks with six
// steps of one or two hits. Tables can be ragged; Fit checks the exact structure.
func (t *Table) Shape() []int {
	var shape []int
	var walk func(v reflect.Value, d int)
	walk = func(v reflect.Value, d int) {
		if len(shape) <= d {
			shape = append(shape, 0)
		}
		shape[d] = max(shape[d], v.Len())
		if v.Type().Elem().Kind() == reflect.Float64 {
			return
		}
		for i := range v.Len() {
			walk(v.Index(i), d+1)
		}
	}
	walk(t.ptr.Elem(), 0)
	return shape
}

// Fit checks that v (decoded JSON: []any nested to the table's depth, numbers as float64) has
// exactly the table's structure and only finite, non-negative numbers, and returns its leaves in
// row order.
func (t *Table) Fit(v any) ([][]float64, error) {
	var out [][]float64
	var walk func(tv reflect.Value, jv any, path string) error
	walk = func(tv reflect.Value, jv any, path string) error {
		arr, ok := jv.([]any)
		if !ok {
			return fmt.Errorf("%vexpected a list of %v, got %v (shape %v)", at(path), tv.Len(), describe(jv), t.Shape())
		}
		if len(arr) != tv.Len() {
			return fmt.Errorf("%vexpected %v entries, got %v (shape %v)", at(path), tv.Len(), len(arr), t.Shape())
		}
		if tv.Type().Elem().Kind() == reflect.Float64 {
			row := make([]float64, len(arr))
			for i, x := range arr {
				f, ok := x.(float64)
				if !ok {
					return fmt.Errorf("%v[%v]: expected a number, got %v", path, i, describe(x))
				}
				if math.IsNaN(f) || math.IsInf(f, 0) || f < 0 {
					return fmt.Errorf("%v[%v]: value must be a finite number >= 0, got %v", path, i, f)
				}
				row[i] = f
			}
			out = append(out, row)
			return nil
		}
		for i := range tv.Len() {
			if err := walk(tv.Index(i), arr[i], fmt.Sprintf("%v[%v]", path, i)); err != nil {
				return err
			}
		}
		return nil
	}
	if err := walk(t.ptr.Elem(), v, ""); err != nil {
		return nil, err
	}
	return out, nil
}

func at(p string) string {
	if p == "" {
		return ""
	}
	return p + ": "
}

func describe(v any) string {
	switch v.(type) {
	case nil:
		return "null"
	case []any:
		return "a list"
	case float64:
		return "a number"
	case string:
		return "a string"
	case bool:
		return "a boolean"
	case map[string]any:
		return "an object"
	}
	return fmt.Sprintf("%T", v)
}

// keepPristine copies every table once, before the first change. Called with mu held.
func keepPristine() {
	if pristine {
		return
	}
	pristine = true
	for _, t := range all {
		for _, l := range t.Leaves() {
			t.pristine = append(t.pristine, append([]float64(nil), l...))
		}
	}
}

// Set writes leaves (as returned by Fit) into the table in place.
func (t *Table) Set(rows [][]float64) {
	mu.Lock()
	defer mu.Unlock()
	keepPristine()
	for i, l := range t.Leaves() {
		copy(l, rows[i])
	}
}

// Builtin returns a copy of the table's built-in leaves.
func (t *Table) Builtin() [][]float64 {
	mu.Lock()
	defer mu.Unlock()
	if !pristine {
		out := [][]float64{}
		for _, l := range t.Leaves() {
			out = append(out, append([]float64(nil), l...))
		}
		return out
	}
	out := make([][]float64, len(t.pristine))
	for i, l := range t.pristine {
		out[i] = append([]float64(nil), l...)
	}
	return out
}

// ResetAll writes the built-in values back into every table.
func ResetAll() {
	mu.Lock()
	defer mu.Unlock()
	if !pristine {
		return
	}
	for _, t := range all {
		for i, l := range t.Leaves() {
			copy(l, t.pristine[i])
		}
	}
}
