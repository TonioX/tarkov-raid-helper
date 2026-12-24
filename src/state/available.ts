import { useMemo } from 'react'
import { isLocked, situation, type Situation } from '../domain/availability.ts'
import { forFaction } from '../domain/filter.ts'
import type { Quest } from '../domain/types.ts'
import { useData } from './data.tsx'
import { useProgress } from './progress.tsx'

export function useSituation(): Situation {
  const { graph } = useData()
  const { profile, progress, faction } = useProgress()
  return useMemo(() => situation(profile, progress, faction, graph), [profile, progress, faction, graph])
}

/** Quests of the chosen faction, without the locked ones when the user asks so. */
export function useMyQuests(): Quest[] {
  const { quests } = useData()
  const { faction, availableOnly } = useProgress()
  const now = useSituation()
  return useMemo(() => {
    const mine = forFaction(quests, faction)
    return availableOnly ? mine.filter((q) => !isLocked(now, q)) : mine
  }, [quests, faction, availableOnly, now])
}
