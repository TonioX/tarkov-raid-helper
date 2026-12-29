import { useState } from 'react'
import type { Exit } from '../domain/types.ts'

export const EXIT_GROUPS = ['pmc', 'scav', 'transit'] as const
export type ExitGroup = (typeof EXIT_GROUPS)[number]

export const isShown = (exit: Exit, groups: readonly ExitGroup[]): boolean =>
  groups.some((g) => g === exit.side || (exit.side === 'shared' && g !== 'transit'))

const KEY = 'tarkov-raid-helper/exits'
const DEFAULT: ExitGroup[] = ['pmc', 'transit']

function saved(): ExitGroup[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return Array.isArray(raw) ? EXIT_GROUPS.filter((g) => raw.includes(g)) : DEFAULT
  } catch {
    return DEFAULT
  }
}

/** Kinds of exits shown on the maps, remembered from one map to the next. */
export function useExitGroups() {
  const [groups, setGroups] = useState(saved)
  const toggle = (group: ExitGroup) => {
    const next = EXIT_GROUPS.filter((g) => groups.includes(g) !== (g === group))
    setGroups(next)
    try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* Kept for this visit only. */ }
  }
  return { groups, toggle }
}
