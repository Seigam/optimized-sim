// Small React hooks for the team screens.
import { useEffect, useState } from 'react'
import { useSettings, useSlotMeta } from '../../data'

/** Current time, refreshed every `intervalMs` (default one minute) for "2 h ago" labels. */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(id)
  }, [intervalMs])
  return now
}

/** Name of the open database slot: the user-given name or "Database 1". */
export function useDatabaseLabel(): string {
  const settings = useSettings()
  const meta = useSlotMeta()
  return meta?.name?.trim() || `Database ${settings.databaseSlot}`
}
