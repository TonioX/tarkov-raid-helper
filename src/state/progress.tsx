import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Profile } from '../domain/availability.ts'
import type { FactionChoice, Status } from '../domain/filter.ts'
import { sanitize, type Backup, type Saved } from '../domain/save.ts'
import { withHeld, type Held } from '../domain/stock.ts'

const KEY = 'tarkov-raid-helper/v1'

interface ProgressState extends Saved {
  setStatus: (ids: string[], status: Status) => void
  setFaction: (faction: FactionChoice) => void
  setProfile: (change: Partial<Profile>) => void
  setAvailableOnly: (on: boolean) => void
  setStation: (slug: string, level: number) => void
  setHeld: (item: string, change: Partial<Held>) => void
  /** Ticks or unticks story steps, and the other marks of the story. */
  setStory: (ids: string[], on: boolean) => void
  /** Replaces what the backup holds, and keeps the rest. */
  restore: (backup: Backup) => void
}

function parse(raw: string | null): Saved {
  try {
    return sanitize(JSON.parse(raw ?? 'null'))
  } catch {
    return sanitize(null)
  }
}

function read(): Saved {
  try {
    return parse(localStorage.getItem(KEY))
  } catch {
    return parse(null)
  }
}

const ProgressContext = createContext<ProgressState | null>(null)

export function useProgress(): ProgressState {
  const state = use(ProgressContext)
  if (!state) throw new Error('useProgress hors de ProgressProvider')
  return state
}

export function ProgressProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState(read)

  // Another tab changed the progress: follow it rather than overwrite it later.
  useEffect(() => {
    const sync = (e: StorageEvent) => { if (e.key === KEY) setSaved(parse(e.newValue)) }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  const update = useCallback((change: (s: Saved) => Saved) => {
    const next = change(read())
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
      setSaved(next)
    } catch {
      setSaved(change) // Storage blocked: keep the change for this visit only.
    }
  }, [])

  const value = useMemo<ProgressState>(() => ({
    ...saved,
    setStatus: (ids, status) => update((s) => {
      const progress = { ...s.progress }
      for (const id of ids) {
        if (status === 'todo') delete progress[id]
        else progress[id] = status
      }
      return { ...s, progress }
    }),
    setFaction: (faction) => update((s) => ({ ...s, faction })),
    setProfile: (change) => update((s) => ({ ...s, profile: { ...s.profile, ...change } })),
    setAvailableOnly: (availableOnly) => update((s) => ({ ...s, availableOnly })),
    setStation: (slug, level) => update((s) => ({ ...s, hideout: { ...s.hideout, [slug]: level } })),
    setHeld: (item, change) => update((s) => ({ ...s, stock: withHeld(s.stock, item, change) })),
    setStory: (ids, on) => update((s) => {
      const story = { ...s.story }
      for (const id of ids) {
        if (on) story[id] = true
        else delete story[id]
      }
      return { ...s, story }
    }),
    restore: (backup) => update((s) => ({ ...s, ...backup })),
  }), [saved, update])

  return <ProgressContext value={value}>{children}</ProgressContext>
}
