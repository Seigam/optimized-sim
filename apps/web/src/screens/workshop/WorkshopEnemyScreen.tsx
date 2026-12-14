// Workshop › Enemy (EN-Workshop-Enemy): basics, resistances, position map with draggable
// targets, the switches, and the exact `target` lines sent to the simulation.
import type { CustomEnemy, Element } from '@osim/core'
import { Badge, Button, Dot, elementColor, Field, MenuRow, NumberInput, Page, Popover, PopoverContent, PopoverTrigger, Switch, cn } from '@osim/ui'
import { baseResist, ELEMENTS_WITH_PHYSICAL, elementLabel, enemyTargetLines, resistAll } from '@osim/workshop'
import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react'
import {
  ConfigLines,
  fmt,
  IssuesNotice,
  issueAt,
  useWorkshopEditor,
  type WorkshopEditor,
  WorkshopColumns,
  WorkshopEditorFallback,
  WorkshopHeader,
  WsCard,
} from './shared'

const IMMUNE = 10
const pctText = (v: number) => (v >= IMMUNE ? 'Immune' : `${fmt(Math.round(v * 1000) / 10, 1)}%`)

export function WorkshopEnemyScreen() {
  const ed = useWorkshopEditor('enemy')
  if (ed.state !== 'ready') return <WorkshopEditorFallback kind="enemy" state={ed.state} />
  return <EnemyEditor ed={ed} />
}

function EnemyEditor({ ed }: { ed: WorkshopEditor<'enemy'> }) {
  const d = ed.draft
  const set = (patch: Partial<CustomEnemy>) => ed.update((x) => ({ ...x, ...patch }))
  const v = ed.validation
  const lines = enemyTargetLines(d)
  const base = baseResist(d.resist)
  const differing = ELEMENTS_WITH_PHYSICAL.find((e) => Math.abs((d.resist[e] ?? 0.1) - base) > 1e-9)
  const used = ed.usedByTeams

  return (
    <Page gap={16}>
      <WorkshopHeader
        ed={ed}
        hideSource
        context={`Enemy · ${used.length ? `used by ${used.join(', ')}` : 'not used by a team yet'}`}
        badges={<Badge tone="jade">Supported directly by the simulation engine</Badge>}
      />
      <IssuesNotice issues={v.issues} />
      <WorkshopColumns
        asideBasis={340}
        main={
          <>
            <WsCard title="Basics">
              <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' }}>
                <Field label="Level" error={issueAt(v, 'level')}>
                  <NumberInput value={d.level} min={1} max={100} align="left" onValueChange={(n) => set({ level: n ?? d.level })} />
                </Field>
                <Field label="HP (each target)" error={issueAt(v, 'hp')}>
                  {d.hp === 'infinite' ? (
                    <NumberInput value={null} nullable placeholder="infinite" align="left" disabled onValueChange={() => undefined} />
                  ) : (
                    <NumberInput value={d.hp} min={1} align="left" onValueChange={(n) => set({ hp: n ?? (d.hp as number) })} />
                  )}
                </Field>
                <Field label="Target count" error={issueAt(v, 'targets')}>
                  <NumberInput
                    value={d.targets.length}
                    min={1}
                    max={10}
                    align="left"
                    onValueChange={(n) => {
                      const count = Math.max(1, Math.min(10, Math.round(n ?? 1)))
                      const targets = d.targets.slice(0, count)
                      while (targets.length < count) {
                        const last = targets[targets.length - 1] ?? { x: 0, y: 2.4, radius: 1 }
                        targets.push({ x: Math.min(5, last.x + 2), y: last.y, radius: last.radius })
                      }
                      set({ targets })
                    }}
                  />
                </Field>
                <Field label="Freeze resistance" error={issueAt(v, 'freezeResist')}>
                  <NumberInput value={d.freezeResist} min={0} max={1} step={0.1} align="left" onValueChange={(n) => set({ freezeResist: n ?? 0 })} />
                </Field>
              </div>
            </WsCard>

            <WsCard
              title="Resistances"
              actions={
                <div className="flex gap-1.5">
                  <Button size="xs" className="h-8 text-12 text-text-2" onClick={() => set({ resist: resistAll(0.1) })}>
                    All 10%
                  </Button>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button size="xs" className="h-8 text-12 text-text-2">
                        Immune to one element
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent flush align="end" heading="Immune to" aria-label="Immune to one element">
                      <div className="py-1">
                        {ELEMENTS_WITH_PHYSICAL.map((e) => (
                          <MenuRow key={e} onSelect={() => set({ resist: { ...d.resist, [e]: IMMUNE } })}>
                            <span className="inline-flex items-center gap-2">
                              <Dot color={elementColor(e)} />
                              {elementLabel(e)}
                            </span>
                          </MenuRow>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>
              }
            >
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {ELEMENTS_WITH_PHYSICAL.map((e) => (
                  <ResistTile
                    key={e}
                    element={e}
                    value={d.resist[e] ?? 0.1}
                    highlight={Math.abs((d.resist[e] ?? 0.1) - base) > 1e-9}
                    error={issueAt(v, `resist.${e}`)}
                    onChange={(r) => set({ resist: { ...d.resist, [e]: r } })}
                  />
                ))}
              </div>
            </WsCard>

            <WsCard title="Other" gap={10}>
              <div className="flex min-h-8 items-center gap-2.5">
                <Switch
                  checked={d.hp === 'infinite'}
                  onCheckedChange={(on) => set(on ? { hp: 'infinite', endWhenDead: false } : { hp: 4_000_000 })}
                  label="Infinite HP (damage mode off)"
                />
              </div>
              <div className="flex min-h-8 flex-wrap items-center gap-2.5">
                <Switch
                  checked={!!d.particles}
                  onCheckedChange={(on) =>
                    ed.update((x) => {
                      const { particles: _p, ...rest } = x
                      return on ? { ...rest, particles: { threshold: 50_000 } } : rest
                    })
                  }
                  label="Energy particles at damage threshold"
                />
                <span className="flex-1" />
                {d.particles ? (
                  <span className="flex items-center gap-2 text-13 text-muted">
                    threshold
                    <NumberInput
                      aria-label="Particle threshold"
                      size="sm"
                      className="w-[120px]"
                      value={d.particles.threshold}
                      min={1}
                      onValueChange={(n) => set({ particles: { ...d.particles!, threshold: n ?? 50_000 } })}
                    />
                  </span>
                ) : (
                  <span className="text-13 text-muted">threshold 50,000</span>
                )}
              </div>
              <div className="flex min-h-8 items-center gap-2.5">
                <Switch
                  checked={d.endWhenDead}
                  disabled={d.hp === 'infinite'}
                  onCheckedChange={(on) => set({ endWhenDead: on })}
                  label="End simulation when targets die"
                />
              </div>
            </WsCard>
          </>
        }
        aside={
          <>
            <WsCard title="Position" meta="drag to move · 1 square = 1 m" gap={10}>
              <PositionMap enemy={d} onMove={(i, t) => set({ targets: d.targets.map((x, j) => (j === i ? t : x)) })} />
              <ul className="m-0 flex list-none flex-col gap-1 p-0 text-13">
                {d.targets.map((t, i) => (
                  <li key={i} className="flex items-center justify-between gap-2">
                    <span>Target {i + 1}</span>
                    <span className="flex items-center gap-1.5 text-muted">
                      x {fmt(t.x, 1)} · y {fmt(t.y, 1)} · radius
                      <NumberInput
                        aria-label={`Target ${i + 1} radius`}
                        size="sm"
                        className="h-7 w-[52px] px-1.5"
                        value={t.radius}
                        min={0.1}
                        max={20}
                        step={0.1}
                        onValueChange={(n) => set({ targets: d.targets.map((x, j) => (j === i ? { ...x, radius: n ?? 1 } : x)) })}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            </WsCard>
            <WsCard title="Lines sent to the simulation" gap={8}>
              <ConfigLines lines={lines} label="Config lines" />
              <span className="text-12 leading-[1.45] text-muted">
                {differing
                  ? `Elemental resistances are added on top of the base value: ${elementLabel(differing)} ${pctText(base)} + ${pctText((d.resist[differing] ?? 0.1) - base)} = ${pctText(d.resist[differing] ?? 0.1)}.`
                  : `Every resistance is ${pctText(base)}, written once as resist=.`}
                {d.hp !== 'infinite' && !d.endWhenDead ? ' Finite HP without “end when targets die” cannot be expressed, so HP is left out.' : ''}
              </span>
            </WsCard>
          </>
        }
      />
    </Page>
  )
}

function ResistTile({
  element,
  value,
  highlight,
  error,
  onChange,
}: {
  element: Element
  value: number
  highlight: boolean
  error: string | undefined
  onChange: (v: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    const t = draft.trim().toLowerCase()
    if (t.startsWith('imm')) onChange(IMMUNE)
    else {
      const n = Number(t.replace('%', '').replace('−', '-'))
      if (Number.isFinite(n)) onChange(Math.round(n * 10) / 1000)
    }
    setDraft(null)
  }
  return (
    <label
      className={cn(
        'flex flex-col gap-1 rounded-tile-sm border bg-raised px-2.5 py-2',
        error ? 'border-danger' : highlight ? 'border-jade' : 'border-transparent',
      )}
      title={error}
    >
      <span className="flex items-center gap-1.5 text-12 text-text-2">
        <Dot color={elementColor(element)} />
        {elementLabel(element)}
      </span>
      <input
        aria-label={`${elementLabel(element)} resistance`}
        aria-invalid={error ? true : undefined}
        value={draft ?? pctText(value)}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => {
          setDraft(value >= IMMUNE ? 'Immune' : String(Math.round(value * 1000) / 10))
          e.target.select()
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
        }}
        className="h-[30px] w-full border-0 bg-transparent p-0 text-18 font-extrabold text-text outline-none"
      />
    </label>
  )
}

const PX_PER_M = 40
const MAP_H = 280
const PLAYER_BOTTOM = 40

/** The position map: player at the bottom center, targets as circles; drag or use arrow keys. */
function PositionMap({ enemy, onMove }: { enemy: CustomEnemy; onMove: (i: number, t: CustomEnemy['targets'][number]) => void }) {
  const ref = useRef<HTMLFieldSetElement>(null)
  const drag = useRef<{ i: number; id: number } | null>(null)
  const round = (n: number) => Math.round(n * 10) / 10
  const toMeters = (e: PointerEvent) => {
    const box = ref.current?.getBoundingClientRect()
    if (!box) return null
    const x = (e.clientX - box.left - box.width / 2) / PX_PER_M
    const y = (box.bottom - e.clientY - PLAYER_BOTTOM) / PX_PER_M
    return { x: round(Math.max(-50, Math.min(50, x))), y: round(Math.max(-50, Math.min(50, y))) }
  }
  const onPointerMove = (e: PointerEvent) => {
    if (!drag.current || drag.current.id !== e.pointerId) return
    const m = toMeters(e)
    const t = enemy.targets[drag.current.i]
    if (m && t) onMove(drag.current.i, { ...t, ...m })
  }
  const onKey = (i: number) => (e: KeyboardEvent) => {
    const t = enemy.targets[i]
    if (!t) return
    const step = e.shiftKey ? 1 : 0.1
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }
    const mv = d[e.key]
    if (!mv) return
    e.preventDefault()
    onMove(i, { ...t, x: round(t.x + mv[0]), y: round(t.y + mv[1]) })
  }
  const desc = enemy.targets.map((t, i) => `target ${i + 1} at x ${t.x}, y ${t.y}, radius ${t.radius} m`).join('; ')
  return (
    <fieldset
      ref={ref}
      aria-label={`Position map. Player at bottom center; ${desc}. Focus a target and use the arrow keys to move it (Shift: 1 m).`}
      onPointerMove={onPointerMove}
      onPointerUp={() => {
        drag.current = null
      }}
      className="relative m-0 min-w-0 overflow-hidden rounded-tile-sm border-0 bg-rail p-0 touch-none select-none"
      style={{
        height: MAP_H,
        backgroundImage:
          'repeating-linear-gradient(0deg, var(--color-subtle) 0 1px, transparent 1px 40px), repeating-linear-gradient(90deg, var(--color-subtle) 0 1px, transparent 1px 40px)',
      }}
    >
      {enemy.targets.map((t, i) => {
        const size = Math.max(10, t.radius * 2 * PX_PER_M)
        return (
          <button
            key={i}
            type="button"
            aria-label={`Target ${i + 1}: x ${t.x}, y ${t.y}`}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              drag.current = { i, id: e.pointerId }
            }}
            onPointerMove={onPointerMove}
            onPointerUp={() => {
              drag.current = null
            }}
            onKeyDown={onKey(i)}
            className="absolute flex cursor-grab items-center justify-center rounded-full border border-dashed text-13 font-extrabold text-text outline-offset-2 active:cursor-grabbing"
            style={{
              left: `calc(50% + ${t.x * PX_PER_M}px)`,
              bottom: PLAYER_BOTTOM + t.y * PX_PER_M,
              width: size,
              height: size,
              transform: 'translate(-50%, 50%)',
              borderColor: elementColor('electro'),
              background: `color-mix(in srgb, ${elementColor('electro')} 12%, transparent)`,
            }}
          >
            {i + 1}
          </button>
        )
      })}
      <span className="pointer-events-none absolute flex flex-col items-center gap-1" style={{ left: '50%', bottom: PLAYER_BOTTOM, transform: 'translate(-50%, 50%)' }}>
        <span className="size-3.5 rounded-full bg-jade" />
        <span className="text-12 font-semibold text-jade">You</span>
      </span>
    </fieldset>
  )
}
