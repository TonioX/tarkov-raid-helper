import { createContext, createElement, use, useMemo, type ReactNode } from 'react'
import { isLocked, situation, type Situation } from '../domain/availability.ts'
import { forFaction } from '../domain/filter.ts'
import { asQuests, chapterState, locksOf } from '../domain/story.ts'
import type { Quest } from '../domain/types.ts'
import { useData } from './data.tsx'
import { useProgress } from './progress.tsx'

const SituationContext = createContext<Situation | null>(null)

/** Worked out once: every quest row asks for it. */
export function SituationProvider({ children }: { children: ReactNode }) {
  const { graph, story: chapters } = useData()
  const { profile, progress, faction, story } = useProgress()
  const locks = useMemo(() => locksOf(chapters, story), [chapters, story])
  const now = useMemo(() => situation(profile, progress, faction, graph, locks), [profile, progress, faction, graph, locks])
  return createElement(SituationContext, { value: now }, children)
}

export function useSituation(): Situation {
  const now = use(SituationContext)
  if (!now) throw new Error('useSituation hors de SituationProvider')
  return now
}

/** Chapters being followed, each shown as a quest with its next steps. */
export function useStoryQuests(): Quest[] {
  const { story: chapters } = useData()
  const { story } = useProgress()
  return useMemo(() => asQuests(chapters.map((c) => chapterState(c, story)).filter((s) => s.followed), 'next'), [chapters, story])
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
