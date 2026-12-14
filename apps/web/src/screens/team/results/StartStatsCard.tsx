// "Stats at the start" (no design; in the style of the Per character card, right after it): each member's stats when
// the simulation starts — gcsim's snapshot after setup (weapon, artifacts, set bonuses, buffs on from the start).
// Hidden for results without the snapshot (older engines). View model: startStatsModel.ts.
import type { ResultMember } from '@osim/results'
import { Card, CellNote, CharacterAvatar, Table, TBody, Td, THead, Th, Tr } from '@osim/ui'
import { useMemo } from 'react'
import { goCharacterKey, weaponDisplayName } from './members'
import { startStatsTable } from './startStatsModel'

export function StartStatsCard({ members }: { members: readonly ResultMember[] }) {
  const table = useMemo(() => startStatsTable(members), [members])
  if (!table) return null
  const { rows, showHeal } = table
  return (
    <Card aria-labelledby="start-stats-title" gap={8}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
        <h2 id="start-stats-title" className="m-0 text-16 font-extrabold">
          Stats at the start
        </h2>
        <span className="text-12 text-muted">when the simulation starts · before buffs that start later</span>
      </div>
      <Table aria-labelledby="start-stats-title" minWidth={showHeal ? 1000 : 900} density="sm">
        <THead>
          <Tr>
            <Th style={{ width: showHeal ? '20%' : '22%' }}>Character</Th>
            <Th align="right">HP</Th>
            <Th align="right">ATK</Th>
            <Th align="right">DEF</Th>
            <Th align="right">EM</Th>
            <Th align="right">Energy Recharge</Th>
            <Th align="right">CRIT Rate</Th>
            <Th align="right">CRIT DMG</Th>
            <Th align="right">DMG Bonus</Th>
            {showHeal && <Th align="right">Healing Bonus</Th>}
          </Tr>
        </THead>
        <TBody>
          {rows.map((r) => {
            const m = r.member
            return (
              <Tr key={m.index}>
                <Th scope="row">
                  <span className="inline-flex items-center gap-2.5">
                    <CharacterAvatar charKey={goCharacterKey(m.key)} name={m.name} element={m.element} size={32} />
                    <span className="inline-flex min-w-0 flex-col leading-[1.3]">
                      <span>{m.name}</span>
                      <span className="text-12 font-medium text-muted">
                        C{m.cons}
                        {m.weapon.key ? ` · ${weaponDisplayName(m.weapon.key)} R${m.weapon.refine}` : ''}
                      </span>
                    </span>
                  </span>
                </Th>
                <Td align="right" muted={!r.known} title={r.baseTitles?.hp}>
                  {r.hp}
                </Td>
                <Td align="right" muted={!r.known} title={r.baseTitles?.atk}>
                  {r.atk}
                </Td>
                <Td align="right" muted={!r.known} title={r.baseTitles?.def}>
                  {r.def}
                </Td>
                <Td align="right" muted={!r.known}>
                  {r.em}
                </Td>
                <Td align="right" muted={!r.known}>
                  {r.er}
                </Td>
                <Td align="right" muted={!r.known} nowrap={!r.crOver} title={r.crTitle}>
                  {r.crOver ? (
                    <>
                      <span className="font-semibold text-warn">{r.cr}</span>
                      <span className="block text-12 font-medium text-warn">{r.crOver}</span>
                    </>
                  ) : (
                    r.cr
                  )}
                </Td>
                <Td align="right" muted={!r.known}>
                  {r.cd}
                </Td>
                <Td align="right" muted={!r.known} nowrap title={r.dmg?.title}>
                  {r.dmg ? (
                    <>
                      {r.dmg.value}
                      <CellNote>
                        {r.dmg.label}
                        {r.dmg.note ? ` · ${r.dmg.note}` : ''}
                      </CellNote>
                    </>
                  ) : (
                    '—'
                  )}
                </Td>
                {showHeal && (
                  <Td align="right" muted={!r.known}>
                    {r.heal}
                  </Td>
                )}
              </Tr>
            )
          })}
        </TBody>
      </Table>
      <div className="text-12 text-muted">
        The engine's stats when the simulation starts: weapon, artifacts, set bonuses and the buffs that are on from the
        start. Buffs that start later are not included; the Event log's hit details show each hit's own CRIT Rate and
        DMG.
      </div>
    </Card>
  )
}
