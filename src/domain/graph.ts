import type { Quest } from './types.ts'

export interface QuestGraph {
  bySlug: Map<string, Quest>
  unlocks: Map<string, Quest[]>
  /** Trader slug -> quests that unlock this trader. Absent when met from the start. */
  traderUnlocks: Map<string, Quest[]>
}

export function buildGraph(quests: Quest[]): QuestGraph {
  const bySlug = new Map(quests.map((q) => [q.slug, q]))
  const unlocks = new Map<string, Quest[]>()
  const traderUnlocks = new Map<string, Quest[]>()
  for (const quest of quests) {
    for (const trader of quest.rewards.traders) {
      traderUnlocks.set(trader, [...(traderUnlocks.get(trader) ?? []), quest])
    }
    for (const { quest: slug } of quest.requires) {
      const list = unlocks.get(slug)
      if (list) list.push(quest)
      else unlocks.set(slug, [quest])
    }
  }
  return { bySlug, unlocks, traderUnlocks }
}

/** Loyalty level (LL) the quest's own trader must have reached, if any. */
export const loyaltyOf = (quest: Quest): number | undefined =>
  quest.traderReqs.find((r) => r.kind === 'level' && r.trader === quest.trader)?.value

function walk(start: string, next: (slug: string) => string[]): Set<string> {
  const seen = new Set<string>()
  const stack = next(start)
  while (stack.length) {
    const slug = stack.pop()!
    if (seen.has(slug)) continue
    seen.add(slug)
    stack.push(...next(slug))
  }
  return seen
}

export const ancestors = (g: QuestGraph, slug: string): Set<string> =>
  walk(slug, (s) => g.bySlug.get(s)?.requires.map((r) => r.quest) ?? [])

export const descendants = (g: QuestGraph, slug: string): Set<string> =>
  walk(slug, (s) => g.unlocks.get(s)?.map((q) => q.slug) ?? [])

/** Ancestors reached only through "completed" prerequisites: a prerequisite may
    also ask for a failed or merely started quest, which must not be ticked off. */
export const requiredCompletions = (g: QuestGraph, slug: string): Set<string> =>
  walk(slug, (s) =>
    g.bySlug.get(s)?.requires
      .filter((r) => r.status.length === 1 && r.status[0] === 'complete')
      .map((r) => r.quest) ?? [])

/** Returns the slugs forming a cycle, or null. */
export function findCycle(quests: Quest[]): string[] | null {
  const { bySlug } = buildGraph(quests)
  const state = new Map<string, 'open' | 'closed'>()
  const path: string[] = []
  const visit = (slug: string): string[] | null => {
    if (state.get(slug) === 'closed') return null
    if (state.get(slug) === 'open') return path.slice(path.indexOf(slug))
    state.set(slug, 'open')
    path.push(slug)
    for (const r of bySlug.get(slug)?.requires ?? []) {
      const cycle = visit(r.quest)
      if (cycle) return cycle
    }
    path.pop()
    state.set(slug, 'closed')
    return null
  }
  for (const q of quests) {
    const cycle = visit(q.slug)
    if (cycle) return cycle
  }
  return null
}
