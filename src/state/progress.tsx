import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { MAX_LEVEL, type Profile } from '../domain/availability.ts'
import type { FactionChoice, Progress, Status } from '../domain/filter.ts'

const KEY = 'tarkov-raid-helper/v1'

interface Saved {
  progress: Progress
  faction: FactionChoice
  profile: Profile
  availableOnly: boolean
}

interface ProgressState extends Saved {
  setStatus: (ids: string[], status: Status) => void
  setFaction: (faction: FactionChoice) => void
  setProfile: (change: Partial<Profile>) => void
  setAvailableOnly: (on: boolean) => void
}

const numbers = (value: unknown): Record<string, number> =>
  Object.fromEntries(Object.entries(value && typeof value === 'object' ? value : {})
    .filter((e): e is [string, number] => Number.isFinite(e[1])))

function parse(raw: string | null): Saved {
  try {
    const saved = JSON.parse(raw ?? '{}') ?? {}
    const level = Math.round(saved.profile?.level)
    return {
      progress: saved.progress && typeof saved.progress === 'object' ? saved.progress : {},
      faction: ['BEAR', 'USEC'].includes(saved.faction) ? saved.faction : 'all',
      profile: {
        level: level >= 1 && level <= MAX_LEVEL ? level : 1,
        loyalty: numbers(saved.profile?.loyalty),
        reputation: numbers(saved.profile?.reputation),
      },
      availableOnly: saved.availableOnly === true,
    }
  } catch {
    return parse(null)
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
  }), [saved, update])

  return <ProgressContext value={value}>{children}</ProgressContext>
}
