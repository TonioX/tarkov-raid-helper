/* Our own corrections of the source, worked out by comparing it with the wiki
   and with the public data of TarkovTracker. Everything here is pure: the
   downloads are in build-corrections.ts. */
import { field, linksOf, pageTitle, plain, section } from './wiki.ts'

type Raw = any

export interface Corrections {
  /** Quests the source lacks, in the shape of the source. */
  added: Raw[]
  /** Quest id -> what replaces the source's values. */
  changed: Record<string, {
    /** Where the quest happens, when no objective says it. */
    maps?: string[]
    requires?: Array<{ task: string; status: string[] }>
    objectives?: Record<string, { maps: string[]; text: string }>
  }>
  /** Outdated twins of a current quest. */
  retired: string[]
  /** Source id -> id used on the site before the source had the quest: keeps the player's progress. */
  ids: Record<string, string>
  /** Disagreements left to a human: the game's own numbers are not overruled. */
  review: Array<{ quest: string; source: string; wiki: string }>
}

export const NO_CORRECTIONS: Corrections = { added: [], changed: {}, retired: [], ids: {}, review: [] }

export const slugOf = (name: string) =>
  name.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** The source's tasks once corrected. What the source has gained since wins over an addition. */
export function withCorrections(tasks: Raw, items: Raw, c: Corrections): Raw {
  const own: Raw[] = Object.values<Raw>(tasks.tasks)
  const bySlug = new Map(own.map((t) => [t.normalizedName, t.id as string]))
  const siteIds: Record<string, string> = { ...c.ids }
  const moved = new Map<string, string>()
  const added = c.added.filter((t) => {
    const id = tasks.tasks[t.id] ? t.id : bySlug.get(t.normalizedName)
    if (!id) return true
    if (id !== t.id) {
      moved.set(t.id, id)
      siteIds[id] ??= t.id
    }
    return false
  })
  // An item the source does not know has no name or picture: the objective's text is enough.
  const exists = (id: string) => Boolean(items.items[id] ?? tasks.questItems[id])
  const usable = (t: Raw) => ({
    ...t,
    objectives: t.objectives.map(({ items: list, questItem, ...o }: Raw) => ({
      ...o,
      ...(list?.some(exists) && { items: list.filter(exists) }),
      ...(questItem && exists(questItem) && { questItem }),
    })),
    finishRewards: { ...t.finishRewards, items: t.finishRewards.items.filter((i: Raw) => exists(i.item)) },
  })
  const known = new Set([...own, ...added].map((t) => t.id))
  const link = (r: Raw) => ({ ...r, task: moved.get(r.task) ?? r.task })
  const relinked = (t: Raw) => ({
    ...t,
    taskRequirements: t.taskRequirements.map(link).filter((r: Raw) => known.has(r.task)),
    failConditions: t.failConditions.map((f: Raw) => (f.type === 'taskStatus' ? link(f) : f))
      .filter((f: Raw) => f.type !== 'taskStatus' || known.has(f.task)),
  })
  const corrected = own.map((t) => {
    const change = c.changed[t.id]
    const siteId = siteIds[t.id]
    if (!change && !siteId) return t
    const have = new Set(t.taskRequirements.map((r: Raw) => r.task))
    return relinked({
      ...t,
      ...(siteId && { siteId }),
      ...(change?.maps && { maps: change.maps }),
      taskRequirements: [...t.taskRequirements, ...(change?.requires ?? []).filter((r) => !have.has(moved.get(r.task) ?? r.task))],
      objectives: t.objectives.map((o: Raw) => {
        const fix = change?.objectives?.[o.id]
        return fix ? { ...o, maps: fix.maps, description: fix.text } : o
      }),
    })
  })
  return { ...tasks, tasks: Object.fromEntries([...corrected, ...added.map(usable).map(relinked)].map((t) => [t.id, t])) }
}

/** Finds the ids behind the names used by the wiki. */
export interface Index {
  /** English map name -> id. */
  maps: Map<string, string>
  /** English trader name -> id. */
  traders: Map<string, string>
  /** Items by English name, else every item sharing the page. */
  item: (title: string) => { ids: string[]; quest: boolean } | undefined
}

type Found = { ids: string[]; quest: boolean }

/** Items and quest items by English name, else by wiki page. */
export function itemIndex(items: Raw, itemNames: Record<string, string>, questItems: Raw, questNames: Record<string, string>): Index['item'] {
  const [byName, byPage] = [new Map<string, Found>(), new Map<string, Found>()]
  const register = (into: Map<string, Found>, key: string | null | undefined, id: string, quest: boolean) => {
    if (!key) return
    const found = into.get(key)
    if (!found) into.set(key, { ids: [id], quest })
    else if (found.quest === quest) found.ids.push(id)
  }
  for (const [list, names, quest] of [[items, itemNames, false], [questItems, questNames, true]] as const) {
    for (const i of Object.values<Raw>(list)) {
      if (i.types?.includes('preset')) continue
      register(byName, names[i.name], i.id, quest)
      register(byPage, pageTitle(i), i.id, quest)
    }
  }
  // The source's order changes from one download to the next.
  for (const found of [...byName.values(), ...byPage.values()]) found.ids.sort()
  return (title) => byName.get(title) ?? byPage.get(title)
}

/** Maps named by a text, leaving out the ones it only points to ("the Woods transit on Reserve"). */
export function mapsIn(text: string, maps: Index['maps']): string[] {
  let rest = plain(text).replace(/(\bto) (?=[A-Z])[^(,]*(?=\(|,|$)/, (all) => (/\btransit from\b/i.test(text) ? '' : all))
  const found: Array<[number, string]> = []
  for (const name of [...maps.keys()].sort((a, b) => b.length - a.length)) {
    const at = rest.search(new RegExp(`\\b${name.replace(/[()+]/g, '\\$&')}(?![\\w])(?! transit)`))
    if (at < 0) continue
    found.push([at, name])
    rest = rest.replaceAll(name, ' '.repeat(name.length))
  }
  return found.sort(([a], [b]) => a - b).map(([, name]) => name)
}

const words = (text: string, maps: Index['maps']) => {
  let bare = plain(text)
  for (const name of [...maps.keys()].sort((a, b) => b.length - a.length)) bare = bare.replaceAll(name, ' ')
  return new Set(bare.toLowerCase().match(/[a-z]{2,}/g) ?? [])
}
/** Share of words in common, maps aside: from 0 to 1. */
export function likeness(a: string, b: string, maps: Index['maps']): number {
  const [x, y] = [words(a, maps), words(b, maps)]
  const both = [...x].filter((w) => y.has(w)).length
  return both ? both / (x.size + y.size - both) : 0
}

/** Best pairs first, each line and each objective used once. */
export function pairs<A, B>(left: A[], right: B[], score: (a: A, b: B) => number, least: number): Map<A, B> {
  const all = left.flatMap((a) => right.map((b) => ({ a, b, s: score(a, b) }))).filter((p) => p.s >= least)
    .sort((p, q) => q.s - p.s)
  const out = new Map<A, B>()
  const taken = new Set<B>()
  for (const { a, b } of all) if (!out.has(a) && !taken.has(b)) { out.set(a, b); taken.add(b) }
  return out
}

/** "Eliminate 15 …", "Hand over the 4 …": a number further on, or part of a name, is no quantity. */
export const countIn = (text: string): number | undefined => {
  const n = plain(text).match(/^(?:Eliminate|Hand over|Find|Obtain|Plant|Stash|Place) (?:the |found in raid )*(\d[\d,]*) /)?.[1]
  return n ? Number(n.replaceAll(',', '')) : undefined
}

const objectiveLines = (page: string) => section(page, 'Objectives').filter((l) => /^\*/.test(l))

/** What the wiki corrects in a quest the source already has. */
export function compare(task: Raw, page: string, en: Record<string, string>, index: Index) {
  const change: Corrections['changed'][string] = {}
  const review: Corrections['review'] = []
  const name = en[task.name] ?? task.normalizedName
  const lines = objectiveLines(page)
  if (!lines.length) return { change, review }
  const textOf = (o: Raw): string => en[o.description] ?? ''
  const nameOf = new Map([...index.maps].map(([n, id]) => [id, n]))
  // Twin lines only differ by their maps: the pair naming the same ones goes first.
  const score = (o: Raw, l: string) => {
    const there = mapsIn(l, index.maps)
    const shared = mapsIn(textOf(o), index.maps).filter((m) => there.includes(m)).length
    return likeness(textOf(o), l, index.maps) + shared / 100
  }
  const matched = pairs<Raw, string>(task.objectives, lines, score, 0.6)

  for (const [o, line] of matched) {
    const [here, there] = [mapsIn(textOf(o), index.maps), mapsIn(line, index.maps)]
    if (here.length && there.length && [...here].sort().join() !== [...there].sort().join()) {
      // A zone placed by the game proves the source right.
      const proven = [...(o.zones ?? []), ...(o.possibleLocations ?? [])].length > 0
      if (proven) review.push({ quest: name, source: textOf(o), wiki: plain(line) })
      else (change.objectives ??= {})[o.id] = { maps: there.map((m) => index.maps.get(m)!), text: plain(line) }
    }
  }
  // Quantities: whatever finds its equal on the other side is set aside, the rest is compared loosely.
  const left = lines.filter((l) => countIn(l))
  const alone = task.objectives.filter((o: Raw) => {
    const at = left.findIndex((l) => countIn(l) === o.count)
    if (at >= 0) left.splice(at, 1)
    return at < 0 && o.count > 1
  })
  const odd = pairs<Raw, string>(alone, left, score, 0.3)
  for (const [o, line] of odd) review.push({ quest: name, source: `${o.count} : ${textOf(o)}`, wiki: plain(line) })
  const located = task.map || task.objectives.some((o: Raw) => o.maps?.some((m: string) => nameOf.has(m)))
  const places = mapsIn(field(page, 'location'), index.maps)
  if (!located && places.length) change.maps = places.map((m) => index.maps.get(m)!)
  return { change, review }
}

/** Among quests sharing one name and trader, the ones whose numbers the wiki contradicts while a twin agrees. */
export function outdatedTwins(twins: Raw[], page: string, en: Record<string, string>, index: Index): string[] {
  const lines = objectiveLines(page).map(countIn).filter((n) => n !== undefined)
  if (twins.length < 2 || !lines.length || twins.some((t) => t.factionName !== 'Any')) return []
  const agrees = (t: Raw) => t.objectives.every((o: Raw) => !(o.count > 1) || lines.includes(o.count))
    && compare(t, page, en, index).review.length === 0
  return twins.some(agrees) ? twins.filter((t) => !agrees(t)).map((t) => t.id) : []
}

export const typeOf = (text: string, item?: { quest: boolean }): string => {
  if (/^(Eliminate|Locate and neutralize)\b/.test(text)) return 'shoot'
  if (/^Hand over\b/.test(text)) return item?.quest ? 'giveQuestItem' : 'giveItem'
  if (/^(Find|Obtain)\b/.test(text)) return item?.quest ? 'findQuestItem' : 'findItem'
  if (/^(Place|Plant|Stash|Hide|Install)\b/.test(text)) return item?.quest ? 'plantQuestItem' : 'plantItem'
  if (/\b(transit from|extract)\b|^Return to the Hideout/i.test(text)) return 'extract'
  if (/^Launch\b/.test(text)) return 'useItem'
  if (/^(Share|Report)\b/.test(text)) return 'dialogue'
  return 'visit'
}

const idOf = (x: Raw) => (typeof x === 'string' ? x : x?.id)

const isGameId = (id: unknown) => typeof id === 'string' && /^[0-9a-f]{24}$/.test(id)

/** Game ids and places of an objective, taken from TarkovTracker's data. */
const placed = (o: Raw) => ({
  ...(isGameId(o.id) && { id: o.id, type: o.type }),
  ...(o.items && { items: o.items.map(idOf) }),
  ...(o.questItem && { questItem: idOf(o.questItem) }),
  ...(o.zones?.length && { zones: o.zones.map((z: Raw) => ({ map: idOf(z.map), position: z.position, outline: z.outline })) }),
  ...(o.possibleLocations?.length && {
    possibleLocations: o.possibleLocations.map((l: Raw) => ({ map: idOf(l.map), positions: l.positions })),
  }),
})

export interface WikiQuest { title: string; page: string }

/** Prerequisites as the page gives them: each entry is one way to get the quest. */
function waysTo(page: string): Array<Array<{ title: string; status: string[] }>> {
  const previous = field(page, 'previous')
  if (/requirements\|/i.test(previous)) return [[]]
  return previous.split(/<br\s*\/?>\s*or\s*<br\s*\/?>/i).map((way) =>
    way.split(/<br\s*\/?>/i).flatMap((part) => linksOf(part).map((title) => ({
      title, status: [/^\s*Accept\b/i.test(part) ? 'active' : 'complete'],
    }))))
}

/** Builds the quests of the wiki that the source lacks. `tracker` completes them where it can.
    `before` holds the ids given last time, by slug: the player's progress hangs on them. */
export function questsFromWiki(
  missing: WikiQuest[], knownIds: Map<string, string>, tracker: Raw[], index: Index, before = new Map<string, string>(),
): Raw[] {
  const trackerFor = (title: string, way: Array<{ title: string }>) => {
    const same = tracker.filter((t) => pageTitle(t) === title)
    return same.find((t) => t.taskRequirements?.some((r: Raw) => way.some((w) => r.task?.name === w.title))) ?? (same.length === 1 ? same[0] : undefined)
  }
  // Ids first: the quests refer to one another.
  const plans = missing.flatMap(({ title, page }) => waysTo(page).map((way, i) => {
    const twin = trackerFor(title, way)
    const slug = slugOf(title) + (i ? `-${i + 1}` : '')
    return { title, page, way, twin, slug, id: before.get(slug) ?? (isGameId(twin?.id) ? twin.id as string : `wiki:${slug}`) }
  }))
  const ids = new Map(knownIds)
  for (const p of plans) if (!ids.has(p.title)) ids.set(p.title, p.id)
  const added = new Set(plans.map((p) => p.id))

  return plans.map(({ title, page, way, twin, slug, id }) => {
    const trader = index.traders.get(linksOf(field(page, 'given by'))[0] ?? '')
    if (!trader) throw new Error(`${title} : marchand inconnu`)
    const lines = objectiveLines(page)
    const fromTracker = pairs<string, Raw>(lines, twin?.objectives ?? [], (l, o) => likeness(l, o.description ?? '', index.maps), 0.5)
    const needed = section(page, 'Requirements').map(plain).filter(Boolean)
    const loyalty = needed.map((l) => l.match(/^Reach Loyalty Level (\d) with (.+)$/)).find((m) => m)
    const requires = way.length
      ? way.filter((w) => ids.has(w.title)).map((w) => ({ task: ids.get(w.title)!, status: w.status }))
      // The wiki only describes the condition: TarkovTracker may know the quest behind it.
      : (twin?.taskRequirements ?? []).map((r: Raw) => ({ task: idOf(r.task), status: r.status }))
        .filter((r: Raw) => added.has(r.task) || [...knownIds.values()].includes(r.task))
    const rivals = linksOf(page.match(/\{\{Multiple choice\|([^}]*)\}\}/i)?.[1] ?? '').filter((t) => ids.has(t))
    const level = field(page, 'PMC level').match(/PvE:\s*(\d+)/i) ?? field(page, 'PMC level').match(/^(\d+)$/)

    const objectives = lines.map((line, i) => {
      const text = plain(line).replace(/^\(Optional\)\s*/, '')
      const item = linksOf(line).map(index.item).find((x) => x)
      const hours = text.match(/during (\d+):00-(\d+):00/)
      const count = countIn(line)
      const type = typeOf(text, item)
      const takesItem = !['shoot', 'extract', 'visit', 'dialogue'].includes(type)
      const more = fromTracker.get(line)
      return {
        id: `${id}:${i + 1}`,
        type,
        description: text,
        maps: mapsIn(line, index.maps).map((m) => index.maps.get(m)!),
        optional: /^\*+\s*'*\(Optional\)/.test(line),
        ...(count && { count }),
        ...(takesItem && item && (item.quest ? { questItem: item.ids[0] } : { items: item.ids })),
        ...(/found (?:\S+ )?in raid|item in raid/i.test(text) && { foundInRaid: true }),
        ...(hours && { timeFromHour: Number(hours[1]), timeUntilHour: Number(hours[2]) }),
        ...(more && placed(more)),
        ...(takesItem && item && !item.quest && { items: item.ids }), // The source's own ids go first.
      } as Raw
    })
    // "Find X in raid" then "hand over X": the same item goes through both.
    for (const o of objectives) {
      if (o.type === 'giveItem' && o.items && objectives.some((f) => f.type === 'findItem' && f.foundInRaid && f.items?.join() === o.items.join())) {
        o.foundInRaid = true
      }
    }
    const rewards = rewardsOf(page, index)
    return {
      id,
      name: title,
      normalizedName: slug,
      trader,
      wikiLink: `https://escapefromtarkov.fandom.com/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
      minPlayerLevel: level ? Number(level[1]) : 0,
      factionName: 'Any',
      experience: rewards.xp,
      maps: mapsIn(field(page, 'location'), index.maps).map((m) => index.maps.get(m)!),
      notes: needed.filter((l) => l !== loyalty?.[0]),
      taskRequirements: requires,
      traderRequirements: (loyalty ? loyalty[2]!.split(/,\s*|\s+and\s+/) : []).flatMap((n) => {
        const who = index.traders.get(n.replace(/\.$/, ''))
        return who ? [{ trader: who, requirementType: 'level', compareMethod: '>=', value: Number(loyalty![1]) }] : []
      }),
      failConditions: rivals.map((t) => ({ type: 'taskStatus', task: ids.get(t)!, status: ['complete'], description: `Complete ${t}` })),
      objectives,
      finishRewards: rewards.finish,
    }
  })
}

function rewardsOf(page: string, index: Index) {
  let xp = 0
  const items: Raw[] = []
  const traderStanding: Raw[] = []
  const amount = (s: string) => Number(s.replaceAll(',', ''))
  for (const line of section(page, 'Rewards')) {
    if (!/^\*[^*]/.test(line)) continue
    const text = plain(line)
    const [link] = linksOf(line)
    const exp = text.match(/^\+([\d,]+) EXP$/)
    const standing = text.match(/ Rep ([+-][\d.]+)$/)
    const money = text.match(/^([\d,]+) (Roubles|Dollars|Euros)$/)
    const goods = text.match(/^([\d,]+)×/)
    if (exp) xp = amount(exp[1]!)
    else if (standing && index.traders.has(link ?? '')) traderStanding.push({ trader: index.traders.get(link!)!, standing: Number(standing[1]) })
    else if (money) items.push({ item: index.item(money[2]!)?.ids[0], count: amount(money[1]!) })
    else if (goods && link) items.push({ item: index.item(link)?.ids[0], count: amount(text.match(/\((\d+)× in the PvE mode\)/)?.[1] ?? goods[1]!) })
  }
  return {
    xp,
    finish: {
      traderStanding, items: items.filter((i) => i.item), offerUnlock: [], craftUnlock: [], skillLevelReward: [], traderUnlock: [],
    },
  }
}
