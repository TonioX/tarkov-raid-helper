import type { FactionChoice, Progress } from './filter.ts'
import { loyaltyOf, type QuestGraph } from './graph.ts'
import type { Quest } from './types.ts'

export const MAX_LEVEL = 79

export interface Profile {
  level: number
  /** Trader slug -> loyalty level, 1 when absent. */
  loyalty: Record<string, number>
  /** Trader slug -> reputation, 0 when absent. */
  reputation: Record<string, number>
}

export interface Situation {
  profile: Profile
  progress: Progress
  faction: FactionChoice
  graph: QuestGraph
  /** "trader:level" -> quests completed among those given at that loyalty level. */
  completed: Map<string, number>
  /** Traders with a started or completed quest: necessarily unlocked. */
  met: Set<string>
}

export function situation(
  profile: Profile, progress: Progress, faction: FactionChoice, graph: QuestGraph,
): Situation {
  const completed = new Map<string, number>()
  const met = new Set<string>()
  for (const quest of graph.bySlug.values()) {
    if (progress[quest.id]) met.add(quest.trader)
    if (progress[quest.id] !== 'done') continue
    const key = `${quest.trader}:${loyaltyOf(quest)}`
    completed.set(key, (completed.get(key) ?? 0) + 1)
  }
  return { profile, progress, faction, graph, completed, met }
}

const holds = (have: number, op: string, want: number): boolean => {
  switch (op) {
    case '>=': return have >= want
    case '>': return have > want
    case '<=': return have <= want
    case '<': return have < want
    case '==': return have === want
    default: return true
  }
}

export const hasLevel = (s: Situation, quest: Quest) => s.profile.level >= quest.level

export const hasTrader = ({ profile }: Situation, r: Quest['traderReqs'][number]) =>
  holds(r.kind === 'level' ? profile.loyalty[r.trader] ?? 1 : profile.reputation[r.trader] ?? 0, r.op, r.value)

export const hasCount = (s: Situation, c: NonNullable<Quest['questCounts']>[number]) =>
  (s.completed.get(`${c.trader}:${c.level}`) ?? 0) >= c.count

export function hasQuest(s: Situation, r: Quest['requires'][number]): boolean {
  const quest = s.graph.bySlug.get(r.quest)
  if (!quest) return true
  // A few common quests list one reserved to a faction: the other cannot do it.
  if (s.faction !== 'all' && quest.faction !== 'Any' && quest.faction !== s.faction) return true
  const status = s.progress[quest.id]
  if (status === 'done' && (r.status.includes('complete') || r.status.includes('active'))) return true
  if (status === 'active' && r.status.includes('active')) return true
  // Failed quests are not tracked, so a quest that only asks for a failure is not held back.
  return r.status.every((x) => x === 'failed')
}

/** A loyalty level above 1 also proves that the trader is unlocked. */
export const hasMet = (s: Situation, trader: string): boolean => {
  const by = s.graph.traderUnlocks.get(trader)
  return !by || s.met.has(trader) || (s.profile.loyalty[trader] ?? 1) > 1
    || by.some((q) => s.progress[q.id] === 'done')
}

/** Another completed quest made this one fail for good. */
export const isExcluded = (s: Situation, quest: Quest) =>
  !quest.restartable && (quest.failedBy ?? []).some((slug) => {
    const other = s.graph.bySlug.get(slug)
    return other && s.progress[other.id] === 'done'
  })

/** Could the trader give this quest now, whatever its own status? */
export const isAvailable = (s: Situation, quest: Quest): boolean =>
  hasLevel(s, quest)
  && hasMet(s, quest.trader)
  && quest.traderReqs.every((r) => hasTrader(s, r))
  && (quest.questCounts ?? []).every((c) => hasCount(s, c))
  && quest.requires.every((r) => hasQuest(s, r))
  && !isExcluded(s, quest)

/** Started and completed quests are never locked. */
export const isLocked = (s: Situation, quest: Quest): boolean =>
  !s.progress[quest.id] && !isAvailable(s, quest)
