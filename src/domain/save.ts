import { MAX_LEVEL, type Profile } from './availability.ts'
import type { FactionChoice, Progress } from './filter.ts'
import type { HideoutLevels } from './hideout.ts'

export interface Saved {
  progress: Progress
  faction: FactionChoice
  profile: Profile
  availableOnly: boolean
  hideout: HideoutLevels
}

/** What a backup file holds. Those made before the hideout existed have none. */
export type Backup = Pick<Saved, 'progress' | 'faction' | 'profile'> & Partial<Pick<Saved, 'hideout'>>

const APP = 'tarkov-raid-helper'
const VERSION = 1

const entries = (value: unknown): Array<[string, unknown]> =>
  value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : []

const numbers = (value: unknown): Record<string, number> =>
  Object.fromEntries(entries(value).filter((e): e is [string, number] => Number.isFinite(e[1])))

/** Turns anything into a usable state: stored data and files may be damaged. */
export function sanitize(raw: unknown): Saved {
  const saved = Object.fromEntries(entries(raw))
  const profile = Object.fromEntries(entries(saved.profile))
  const level = typeof profile.level === 'number' ? Math.round(profile.level) : 1
  return {
    progress: Object.fromEntries(entries(saved.progress)
      .filter((e): e is [string, 'active' | 'done'] => e[1] === 'active' || e[1] === 'done')),
    faction: saved.faction === 'BEAR' || saved.faction === 'USEC' ? saved.faction : 'all',
    profile: {
      level: level >= 1 && level <= MAX_LEVEL ? level : 1,
      loyalty: numbers(profile.loyalty),
      reputation: numbers(profile.reputation),
    },
    availableOnly: saved.availableOnly === true,
    hideout: numbers(saved.hideout),
  }
}

export const toFile = ({ progress, faction, profile, hideout }: Saved, now: Date): string =>
  JSON.stringify({ app: APP, version: VERSION, exportedAt: now.toISOString(), progress, faction, profile, hideout }, null, 2)

export type ImportError = 'unreadable' | 'foreign' | 'newer'

export interface Import {
  saved: Backup
  exportedAt: Date | null
  /** Quests of the file that no longer exist: left out. */
  unknown: number
}

export function fromFile(text: string, knownIds: ReadonlySet<string>): Import | ImportError {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return 'unreadable'
  }
  const file = Object.fromEntries(entries(raw))
  if (file.app !== APP || typeof file.version !== 'number' || !file.progress) return 'foreign'
  if (file.version > VERSION) return 'newer'
  const { progress, faction, profile, hideout } = sanitize(file)
  const all = Object.entries(progress)
  const known = all.filter(([id]) => knownIds.has(id))
  const date = typeof file.exportedAt === 'string' ? new Date(file.exportedAt) : null
  return {
    saved: { progress: Object.fromEntries(known), faction, profile, ...(file.hideout !== undefined && { hideout }) },
    exportedAt: date && !Number.isNaN(date.getTime()) ? date : null,
    unknown: all.length - known.length,
  }
}

export function countProgress(progress: Progress) {
  const all = Object.values(progress)
  const done = all.filter((s) => s === 'done').length
  return { done, active: all.length - done }
}
