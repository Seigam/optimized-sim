// Per character table (EN-Results).
import { type CharacterTable, reactionLabel } from '@osim/results'
import { Card, CellNote, CharacterAvatar, elementColor, Table, TBody, Td, TFoot, THead, Th, Tr } from '@osim/ui'
import { fmt1, fmtInt, fmtPct, fmtPct0, fmtSec } from './format'
import { goCharacterKey, weaponDisplayName } from './members'

/** Energy waits shorter than this (seconds per iteration on average) are noise, not a problem. */
export const ENERGY_WAIT_MIN_S = 0.05

/** Reactions that happen at least once every 20 iterations. */
const notable = <T extends { count: number }>(xs: T[]) => xs.filter((x) => x.count >= 0.05)

export function CharacterTableCard({ table }: { table: CharacterTable }) {
  const { rows, total } = table
  const shorts = new Map<string, string>()
  for (const r of rows) for (const x of r.reactionsBy) shorts.set(x.short, reactionLabel(x.reaction))
  const legend = [...shorts.entries()].map(([s, l]) => `${s} ${l}`).join(' · ')
  return (
    <Card aria-labelledby="pc-title" gap={8}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
        <h2 id="pc-title" className="m-0 text-16 font-extrabold">
          Per character
        </h2>
        <span className="text-12 text-muted">
          per iteration ({fmtSec(table.durationS)}) · average of {fmtInt(table.iterations)} iterations
        </span>
      </div>
      <Table aria-labelledby="pc-title" minWidth={860} density="sm">
        <THead>
          <Tr>
            <Th style={{ width: '24%' }}>Character</Th>
            <Th align="right" style={{ width: '9%' }}>
              DPS
            </Th>
            <Th style={{ width: '15%' }}>Share</Th>
            <Th align="right" style={{ width: '10%' }}>
              Damage
            </Th>
            <Th align="right" style={{ width: '11%' }}>
              Field time
            </Th>
            <Th align="right" style={{ width: '7%' }}>
              Actions
            </Th>
            <Th align="right" style={{ width: '13%' }}>
              Reactions triggered
            </Th>
            <Th align="right" style={{ width: '11%' }}>
              Energy
            </Th>
          </Tr>
        </THead>
        <TBody>
          {rows.map((r) => (
            <Tr key={r.index}>
              <Th scope="row">
                <span className="inline-flex items-center gap-2.5">
                  <CharacterAvatar charKey={goCharacterKey(r.key)} name={r.name} element={r.element} size={32} />
                  <span className="inline-flex min-w-0 flex-col leading-[1.3]">
                    <span>{r.name}</span>
                    <span className="text-12 font-medium text-muted">
                      C{r.cons}
                      {r.weapon.key ? ` · ${weaponDisplayName(r.weapon.key)} R${r.weapon.refine}` : ''}
                    </span>
                  </span>
                </span>
              </Th>
              <Td align="right" strong>
                {fmtInt(r.dps.mean)}
              </Td>
              <Td>
                <span className="inline-flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="inline-block h-1.5 w-[72px] overflow-hidden rounded-[3px] bg-raised"
                  >
                    <span
                      className="block h-1.5 rounded-[3px]"
                      style={{ width: `${Math.min(100, r.share * 100)}%`, background: elementColor(r.element) }}
                    />
                  </span>
                  {fmtPct(r.share)}
                </span>
              </Td>
              <Td align="right">{fmtInt(r.damage)}</Td>
              <Td align="right" nowrap>
                {fmtSec(r.fieldTimeS)}
                <CellNote>{fmtPct0(r.fieldShare)}</CellNote>
              </Td>
              <Td align="right">{fmt1(r.actions)}</Td>
              <Td align="right" nowrap>
                {fmt1(r.reactions)}
                {notable(r.reactionsBy).length > 0 && (
                  <CellNote>
                    {notable(r.reactionsBy)
                      .map((x) => `${x.short} ${fmt1(x.count)}`)
                      .join(' · ')}
                  </CellNote>
                )}
              </Td>
              <Td align="right" nowrap>
                {fmtInt(r.energy)}
                {r.energyWaitS >= ENERGY_WAIT_MIN_S ? (
                  <span className="ml-1.5 font-semibold text-warn">wait {fmt1(r.energyWaitS)} s</span>
                ) : r.energyWaitS > 0 ? (
                  <CellNote>wait &lt; 0.1 s</CellNote>
                ) : (
                  <CellNote>no wait</CellNote>
                )}
              </Td>
            </Tr>
          ))}
        </TBody>
        <TFoot>
          <Tr>
            <Th scope="row" strong>
              Team
            </Th>
            <Td align="right">{fmtInt(total.dps)}</Td>
            <Td>100%</Td>
            <Td align="right">{fmtInt(total.damage)}</Td>
            <Td align="right">{fmtSec(total.fieldTimeS)}</Td>
            <Td align="right">{fmt1(total.actions)}</Td>
            <Td align="right">{fmt1(total.reactions)}</Td>
            <Td align="right">{fmtInt(total.energy)}</Td>
          </Tr>
        </TFoot>
      </Table>
      <div className="text-12 text-muted">
        {legend ? `${legend} · ` : ''}Actions exclude swaps · Energy: received per iteration (particles, orbs and flat
        restores); wait: time the burst waited for energy
      </div>
    </Card>
  )
}
