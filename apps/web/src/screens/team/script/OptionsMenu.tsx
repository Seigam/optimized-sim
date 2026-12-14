// "1000 iterations ▾" (EN-Script header): iterations, swap delay and starting energy of the script version. When the
// script has its own `options` line (a pasted gcsim config), its values win (gcsim: the later statement wins): the
// button shows what the engine will use and the overridden fields are read-only here. Starting energy has no `options`
// key in gcsim: "Empty" adds `+params=[start_energy=0]` to every generated `char` line; the script's own `char` lines
// run as written, so the menu names those members.
import type { EffectiveOptions } from '@osim/config-gen'
import type { ScriptOptions } from '@osim/core'
import {
  Button,
  Field,
  IconChevronDown,
  NumberInput,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Segmented,
} from '@osim/ui'
import { fmtInt } from '../results/format'

const PRESETS = ['100', '500', '1000', '5000', '10000'] as const

const SCRIPT_HINT = 'Set by the options line in the script, which overrides this value. Change it in the script.'

type StartEnergy = NonNullable<ScriptOptions['startEnergy']>
const START_ENERGY: { value: StartEnergy; label: string; grow: number }[] = [
  { value: 'full', label: 'Full (gcsim default)', grow: 3 },
  { value: 'empty', label: 'Empty (0)', grow: 2 },
]

const PARAM = <code className="font-mono">+params=[start_energy=0]</code>

function joinAnd(xs: readonly string[]): string {
  if (xs.length <= 1) return xs[0] ?? ''
  return `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`
}

export function OptionsMenu({
  options,
  effective,
  scriptChars = [],
  onChange,
}: {
  options: ScriptOptions
  /** what the engine will use (GeneratedConfig.effectiveOptions); undefined while the setup is generated */
  effective?: EffectiveOptions | undefined
  /**
   * names of the members whose `char` line is the script's own and does not set `start_energy`
   * (startEnergyScriptMembers): "Empty" does not reach them
   */
  scriptChars?: readonly string[] | undefined
  onChange: (patch: Partial<ScriptOptions>) => void
}) {
  const itersFromScript = effective?.fromScript.iterations ?? false
  const swapFromScript = effective?.fromScript.swapDelay ?? false
  const iterations = itersFromScript && effective ? effective.iterations : options.iterations
  const swapDelay = swapFromScript && effective ? effective.swapDelay : options.swapDelay
  const preset = (PRESETS as readonly string[]).includes(String(iterations)) ? String(iterations) : ''
  const startEnergy: StartEnergy = options.startEnergy ?? 'full'
  const one = scriptChars.length === 1
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="lg" iconAfter={<IconChevronDown size={12} className="text-muted" />}>
          {fmtInt(iterations)} iterations
          {itersFromScript && <span className="text-12 font-semibold text-muted">· script</span>}
          {startEnergy === 'empty' && <span className="text-12 font-semibold text-muted">· 0 energy</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Simulation options" align="end" className="w-[340px]">
        <div className="flex flex-col gap-3.5">
          <Field
            label="Iterations"
            hint={itersFromScript ? SCRIPT_HINT : 'More iterations give a steadier average and take longer.'}
          >
            <div className="flex flex-col gap-2">
              <Segmented
                aria-label="Iteration presets"
                size="sm"
                fullWidth
                value={preset}
                disabled={itersFromScript}
                onValueChange={(v) => onChange({ iterations: Number(v) })}
                options={PRESETS.map((p) => ({ value: p, label: fmtInt(Number(p)) }))}
              />
              <NumberInput
                value={iterations}
                min={1}
                max={100000}
                step={100}
                disabled={itersFromScript}
                onValueChange={(v) => v !== null && onChange({ iterations: Math.round(v) })}
              />
            </div>
          </Field>
          <Field
            label="Swap delay"
            hint={
              swapFromScript
                ? SCRIPT_HINT
                : 'Frames between swapping out and the next character acting (gcsim default 12).'
            }
          >
            <NumberInput
              value={swapDelay}
              min={0}
              max={120}
              steppers
              trailing="frames"
              disabled={swapFromScript}
              onValueChange={(v) => v !== null && onChange({ swapDelay: Math.round(v) })}
            />
          </Field>
          <Field
            label="Starting energy"
            hint={
              startEnergy === 'full' ? (
                'Energy every character starts the simulation with.'
              ) : scriptChars.length > 0 ? (
                <span className="text-warn">
                  Not applied to {joinAnd(scriptChars)}: {one ? 'the' : 'their'} char {one ? 'line is' : 'lines are'}{' '}
                  the script's own. Add {PARAM} to {one ? 'it' : 'them'}.
                </span>
              ) : (
                <>Characters start with 0 energy: {PARAM} on every generated char line.</>
              )
            }
          >
            <Segmented
              aria-label="Starting energy"
              size="sm"
              fullWidth
              value={startEnergy}
              onValueChange={(v) => onChange({ startEnergy: v })}
              options={START_ENERGY}
            />
          </Field>
          <div className="text-12 text-muted">Options are saved with the next script version.</div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
