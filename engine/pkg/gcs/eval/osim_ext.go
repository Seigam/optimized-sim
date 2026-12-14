package eval

// osim: extension point for built-in functions that live outside this package.
//
// gcsim's built-in functions are hard-wired in initSysFuncs. optimized-sim adds its own
// (osim_buff, ...) from pkg/osim without touching the evaluator: pkg/osim calls
// RegisterExtSysFunc from an init() and initSysFuncs adds every registered function to the
// global environment of each run.

import (
	"fmt"
	"sort"
	"sync"

	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/gcs/ast"
)

// ExtSysFunc is a built-in function implemented outside this package. args holds the evaluated
// call arguments converted to Go values: float64 for numbers, string for strings, nil for null
// (functions and maps are rejected before the call). The returned value is converted back:
// nil -> null, bool -> 0/1, int/int64/float64 -> number, string -> string. Returning an
// error stops the run with that error, prefixed by the call position.
type ExtSysFunc func(c *core.Core, args []any) (any, error)

var (
	extMu       sync.RWMutex
	extSysFuncs = map[string]ExtSysFunc{}
)

// RegisterExtSysFunc adds a built-in function available to every gcsl program. It panics if
// the name is registered twice. Call it from an init() function.
func RegisterExtSysFunc(name string, f ExtSysFunc) {
	extMu.Lock()
	defer extMu.Unlock()
	if _, dup := extSysFuncs[name]; dup {
		panic("eval: RegisterExtSysFunc called twice for " + name)
	}
	extSysFuncs[name] = f
}

// ExtSysFuncNames lists the registered extension built-ins, sorted.
func ExtSysFuncNames() []string {
	extMu.RLock()
	defer extMu.RUnlock()
	names := make([]string, 0, len(extSysFuncs))
	for k := range extSysFuncs {
		names = append(names, k)
	}
	sort.Strings(names)
	return names
}

func (e *Eval) initExtSysFuncs(env *Env) {
	extMu.RLock()
	defer extMu.RUnlock()
	if len(extSysFuncs) == 0 {
		return
	}
	// sorted so the environment is built the same way every run
	names := make([]string, 0, len(extSysFuncs))
	for k := range extSysFuncs {
		names = append(names, k)
	}
	sort.Strings(names)
	for _, name := range names {
		f := extSysFuncs[name]
		e.addSysFunc(name, e.wrapExtSysFunc(name, f), env)
	}
}

func (e *Eval) wrapExtSysFunc(name string, f ExtSysFunc) func(c *ast.CallExpr, env *Env) (Obj, error) {
	return func(c *ast.CallExpr, env *Env) (Obj, error) {
		args := make([]any, 0, len(c.Args))
		for i, arg := range c.Args {
			v, err := e.evalExpr(arg, env)
			if err != nil {
				return nil, err
			}
			switch x := v.(type) {
			case *number:
				args = append(args, ntof(x))
			case *strval:
				args = append(args, x.str)
			case *null:
				args = append(args, nil)
			default:
				return nil, ast.NewErrorf(e.file.Position(c.Pos), "%v: argument %v has unsupported type %v", name, i, v.Typ())
			}
		}
		if e.Core == nil {
			return nil, ast.NewErrorf(e.file.Position(c.Pos), "%v can only be used while a simulation runs", name)
		}
		res, err := f(e.Core, args)
		if err != nil {
			return nil, ast.NewErrorf(e.file.Position(c.Pos), "%v: %v", name, err)
		}
		switch x := res.(type) {
		case nil:
			return &null{}, nil
		case bool:
			return bton(x), nil
		case int:
			return &number{ival: int64(x), fval: float64(x)}, nil
		case int64:
			return &number{ival: x, fval: float64(x)}, nil
		case float64:
			return &number{fval: x, isFloat: true}, nil
		case string:
			return &strval{str: x}, nil
		default:
			return nil, fmt.Errorf("%v returned unsupported type %T", name, res)
		}
	}
}
