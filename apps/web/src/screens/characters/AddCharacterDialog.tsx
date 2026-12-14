// "Add character" picker: every GO character the database does not have yet.
import { allCharacterKeys } from '@genshin-optimizer/gi/consts'
import {
  type CharacterKey,
  characterElement,
  characterName,
  characterRarity,
  getInventory,
  isGameCharacterKey,
} from '@osim/inventory'
import { CharacterAvatar, Dialog, DialogContent, EmptyState, rarityColor, SearchInput } from '@osim/ui'
import { useNavigate } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { useCharacters } from '../../data'
import { matchesSearch } from './common'

function safe<T>(fn: () => T): T | undefined {
  try {
    return fn()
  } catch {
    return undefined
  }
}

export function AddCharacterDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const owned = useCharacters()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const options = useMemo(() => {
    const have = new Set<string>(owned.map((c) => c.key))
    return allCharacterKeys
      .filter((k) => !have.has(k) && isGameCharacterKey(k))
      .map((key) => ({ key, name: characterName(key), element: safe(() => characterElement(key)), rarity: safe(() => characterRarity(key)) }))
      .filter((o) => o.element)
      .sort((a, b) => a.name.localeCompare(b.name, 'en'))
  }, [owned])
  const shown = options.filter((o) => matchesSearch(`${o.name} ${o.element}`.toLowerCase(), q))

  const add = (key: CharacterKey) => {
    getInventory().addCharacter(key)
    onOpenChange(false)
    void navigate({ to: '/characters/$charKey', params: { charKey: key } })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent title="Add character" description="Added at level 1 with GO's default weapon; set the level and talents on the next page." width={720}>
          <div className="flex flex-col gap-3.5">
            <SearchInput aria-label="Search characters to add" placeholder="Name or element" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
            {shown.length === 0 ? (
              <EmptyState title={options.length === 0 ? 'You have every character' : 'No character matches'} />
            ) : (
              <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2 p-0">
                {shown.map((o) => (
                  <li key={o.key}>
                    <button
                      type="button"
                      onClick={() => add(o.key)}
                      className="flex w-full items-center gap-2.5 rounded-tile-sm border border-line p-2 text-left text-13 font-semibold hover:border-jade hover:bg-jade-tint"
                      style={{ borderBottomColor: rarityColor(o.rarity) }}
                    >
                      <CharacterAvatar charKey={o.key} name={o.name} element={o.element} size={40} />
                      <span className="min-w-0 leading-[1.3]">{o.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
