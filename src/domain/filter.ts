import type { Quest } from './types.ts'

export type Status = 'todo' | 'active' | 'done'
export type Progress = Record<string, 'active' | 'done'>
export type FactionChoice = 'all' | 'BEAR' | 'USEC'

/** Pseudo-map for objectives that can be done anywhere. */
export const ANY_MAP = 'toutes'

export interface QuestFilter {
  search?: string
  trader?: string
  map?: string
  status?: 'open' | 'active' | 'done' | 'all'
}

export const normalize = (text: string): string =>
  text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’]/g, "'").toLowerCase().trim()

export const statusOf = (progress: Progress, quest: Quest): Status =>
  // A chapter only shows up as a quest while it is being played.
  quest.chapter ? 'active' : progress[quest.id] ?? 'todo'

export const forFaction = (quests: Quest[], faction: FactionChoice): Quest[] =>
  faction === 'all' ? quests : quests.filter((q) => q.faction === 'Any' || q.faction === faction)

export function filterQuests(quests: Quest[], filter: QuestFilter, progress: Progress): Quest[] {
  const words = normalize(filter.search ?? '').split(/\s+/).filter(Boolean)
  return quests.filter((q) => {
    if (filter.trader && q.trader !== filter.trader) return false
    if (filter.map === ANY_MAP ? q.maps.length > 0 : filter.map && !q.maps.includes(filter.map)) return false
    const status = statusOf(progress, q)
    if (filter.status === 'open' && status === 'done') return false
    if (filter.status === 'active' && status !== 'active') return false
    if (filter.status === 'done' && status !== 'done') return false
    if (words.length) {
      const text = normalize(`${q.name} ${q.altName}`)
      if (!words.every((w) => text.includes(w))) return false
    }
    return true
  })
}
