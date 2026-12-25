import type { Objective, Quest, Station } from './types.ts'

export type NeedKind = 'hand' | 'find' | 'place' | 'use' | 'build'

const KIND_BY_TYPE: Record<string, NeedKind> = {
  giveItem: 'hand',
  findItem: 'find',
  plantItem: 'place',
  mark: 'place',
  useItem: 'use',
  buildWeapon: 'build',
}

export interface NeedUse {
  quest: Quest
  objective: Objective
  kind: NeedKind
  count: number
  foundInRaid: boolean
}

/** Items asked by one level of a hideout station. */
export interface HideoutUse {
  station: Station
  level: number
  kind: 'upgrade'
  items: string[]
  count: number
  foundInRaid: boolean
}

export interface Need<U extends NeedUse | HideoutUse = NeedUse> {
  key: string
  /** Several items means "any of these". */
  items: string[]
  total: number
  foundInRaid: number
  uses: U[]
}

const itemsKey = (o: { items?: string[] }) => [...(o.items ?? [])].sort().join('+')

const sameUse = (a: NeedUse | HideoutUse, b: NeedUse | HideoutUse): boolean =>
  a.kind === b.kind && a.foundInRaid === b.foundInRaid
  && ('quest' in a ? 'quest' in b && a.quest === b.quest : 'station' in b && a.station === b.station && a.level === b.level)

/** Items one quest asks for. "Find X" then "hand over X" counts once. */
export function questNeeds(quest: Quest): NeedUse[] {
  const handed = new Set(
    quest.objectives.filter((o) => o.type === 'giveItem' && !o.optional).map(itemsKey),
  )
  return quest.objectives.flatMap((objective): NeedUse[] => {
    const kind = KIND_BY_TYPE[objective.type]
    if (!kind || objective.optional || !objective.items?.length) return []
    if (kind === 'find' && handed.has(itemsKey(objective))) return []
    return [{
      quest,
      objective,
      kind,
      count: objective.count ?? 1,
      foundInRaid: objective.foundInRaid ?? false,
    }]
  })
}

/** Totals per item. A quest asking for the same item several times gets one line. */
export function sumNeeds<U extends NeedUse | HideoutUse>(uses: U[]): Need<U>[] {
  const needs = new Map<string, Need<U>>()
  for (const use of uses) {
    const asked: { items?: string[] } = 'quest' in use ? use.objective : use
    const key = itemsKey(asked)
    let need = needs.get(key)
    if (!need) {
      need = { key, items: asked.items!, total: 0, foundInRaid: 0, uses: [] }
      needs.set(key, need)
    }
    need.total += use.count
    if (use.foundInRaid) need.foundInRaid += use.count
    const same = need.uses.find((u) => sameUse(u, use))
    if (same) same.count += use.count
    else need.uses.push({ ...use })
  }
  return [...needs.values()]
}

export interface KeyNeed { key: string; items: string[]; quests: Quest[] }

export function keyNeeds(entries: Array<{ quest: Quest; objectives: Objective[] }>): KeyNeed[] {
  const out = new Map<string, KeyNeed>()
  for (const { quest, objectives } of entries) {
    for (const items of objectives.flatMap((o) => o.keys ?? [])) {
      const key = [...items].sort().join('+')
      const need = out.get(key) ?? { key, items, quests: [] }
      if (!need.quests.includes(quest)) need.quests.push(quest)
      out.set(key, need)
    }
  }
  return [...out.values()]
}
