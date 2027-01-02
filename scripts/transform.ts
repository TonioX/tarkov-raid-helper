import { bossZonesOf } from './bosses.ts'
import { exitsOf, type ExitContext, type WikiExits } from './exits.ts'
import type { Bounds } from '../src/domain/geometry.ts'
import type { RawStep, Story } from './story.ts'
import { pageTitle } from './wiki.ts'
import type { Chapter, Dataset, Item, MapAccess, Objective, PrereqStatus, Quest, Spot, Station, StoryStep } from '../src/domain/types.ts'
import { MAP_VARIANTS, ORDINARY_MOBS, MAX_LISTED_ITEMS, QUEST_COUNT_TYPES, TRADER_ORDER } from './config.ts'

/* The source is external and loosely shaped: it is read as `any` here, and only here. */
type Raw = any
type Strings = Record<string, string>

export interface Source {
  tasks: Raw
  traders: Raw
  maps: Raw
  items: Raw
  hideout: Raw
  loyalty: {
    /** Variable id -> the trader loyalty level whose completed quests it counts. */
    variables: Record<string, { trader: string; level: number }>
    /** Quest id -> loyalty level given by the wiki only. */
    quests: Record<string, number>
  }
  /** Drawn maps, by slug. */
  geometry: Record<string, { bounds: Bounds }>
  exits: WikiExits
  story: Story
  /** English sentence of the story -> its translation. Absent in English. */
  storyTexts?: Strings
  /** Chapter names in the other language. */
  storyAlt?: Strings
  tr: { tasks: Strings; tasksAlt: Strings; traders: Strings; maps: Strings; items: Strings; hideout: Strings; mapsEn: Strings; itemsEn: Strings }
}

export function hideVariants(slugs: string[]): string[] {
  const unique = [...new Set(slugs)]
  return unique.filter((slug) => !unique.includes(MAP_VARIANTS[slug] ?? ''))
}

/** A new map reaches the quests before anyone has drawn it: its spots wait for the drawing. */
export function placeable(spots: Spot[], maps: string[], drawn: Set<string>): Spot[] | undefined {
  const kept = spots.filter((s) => maps.includes(s.map) && drawn.has(s.map))
  return kept.length ? kept : undefined
}

/** A condition the site now checks by itself is no longer a mere note. */
const notesOf = (notes: string[] | undefined, waits: { step?: string; text: string } | undefined): string[] | undefined => {
  const kept = (notes ?? []).filter((n) => !waits || !n.startsWith(waits.text))
  return kept.length ? kept : undefined
}

export function transform(src: Source, meta: Dataset['meta']): Dataset {
  const { tr } = src
  const drawn = new Set(Object.keys(src.geometry))
  const rawTasks: Raw[] = Object.values(src.tasks.tasks)
  const items: Record<string, Item> = {}

  const useItem = (id: string): string => {
    if (items[id]) return id
    const real = src.items.items[id]
    const raw = real ?? src.tasks.questItems[id]
    if (!raw) throw new Error(`Objet inconnu : ${id}`)
    const strings = real ? tr.items : tr.tasks
    // A weapon alone is a bare receiver: what players carry is the complete build.
    const built = src.items.items[raw.properties?.defaultPreset] ?? raw
    items[id] = {
      name: strings[raw.name] ?? raw.name,
      short: strings[raw.shortName] ?? raw.shortName,
      icon: built.iconLink,
      size: [built.width, built.height],
      ...(raw.backgroundColor && { tint: raw.backgroundColor }),
      ...(raw.wikiLink && { wiki: raw.wikiLink }),
      ...(!real && { quest: true as const }),
    }
    return id
  }
  const useItems = (list: Raw): string[] | undefined => {
    const ids = (list ?? []).flat().map((x: Raw) => (typeof x === 'string' ? x : x.id))
    return ids.length ? [...new Set<string>(ids)].map(useItem) : undefined
  }
  /** Alternatives, each being a set of items needed together. */
  const useSets = (list: Raw): string[][] | undefined => {
    const sets = (list ?? []).map((set: Raw) => useItems([set]) ?? []).filter((set: string[]) => set.length)
    return sets.length ? sets : undefined
  }
  const traderSlug = (id: string): string => {
    const trader = src.traders[id]
    if (!trader) throw new Error(`Marchand inconnu : ${id}`)
    return trader.normalizedName
  }
  const taskSlug = (id: string): string => {
    const task = src.tasks.tasks[id]
    if (!task) throw new Error(`Quête inconnue : ${id}`)
    return task.normalizedName
  }
  const mapSlugs = (ids: string[] | null | undefined): string[] =>
    hideVariants((ids ?? []).map((id) => {
      const map = src.maps.maps[id]
      if (!map) throw new Error(`Carte inconnue : ${id}`)
      return map.normalizedName
    }))

  const round = (n: number) => Math.round(n * 10) / 10
  const toSpot = (mapId: string, p: Raw, outline?: Raw[]): Spot => ({
    map: src.maps.maps[mapId]?.normalizedName,
    x: round(p.x),
    y: round(p.y),
    z: round(p.z),
    ...(outline?.length && { outline: outline.map((c): [number, number] => [round(c.x), round(c.z)]) }),
  })
  const toSpots = (o: Raw, maps: string[]): Spot[] | undefined => {
    const spots: Spot[] = [
      ...(o.zones ?? []).map((z: Raw) => toSpot(z.map, z.position, z.outline)),
      ...(o.possibleLocations ?? []).flatMap((l: Raw) => l.positions.map((p: Raw) => toSpot(l.map, p))),
    ]
    // A named exit has no zone in the quest, but the map data knows where it is.
    if (!spots.length && o.exitName) {
      for (const id of o.maps ?? []) {
        for (const e of src.maps.maps[id]?.extracts ?? []) {
          if (e.name === o.exitName && e.position) spots.push(toSpot(id, e.position, e.outline))
        }
      }
    }
    return placeable(spots, maps, drawn)
  }

  const toObjective = (o: Raw): Objective => {
    const accepted: string[] = (
      o.items ?? o.useAny ?? [o.questItem ?? o.markerItem ?? o.item].filter(Boolean)
    )
    const anyItem = accepted.length > MAX_LISTED_ITEMS
    const stats = Object.entries<Raw>(o.buildAttributes ?? {})
      .filter(([, v]) => v.value > 0)
      .map(([stat, v]) => ({ stat, value: v.value, op: v.compareMethod }))
    const maps = mapSlugs(o.maps)
    const objective: Objective = {
      id: o.id,
      type: o.type,
      text: tr.tasks[o.description] ?? o.description,
      maps,
      spots: toSpots(o, maps),
      optional: o.optional || undefined,
      count: o.count ?? undefined,
      items: anyItem ? undefined : useItems(accepted),
      anyItem: anyItem || undefined,
      foundInRaid: o.foundInRaid || undefined,
      minDurability: o.minDurability || undefined,
      maxDurability: o.maxDurability < 100 ? o.maxDurability : undefined,
      dogTagLevel: o.dogTagLevel || undefined,
      keys: o.requiredKeys?.length
        ? o.requiredKeys.map((any: string[]) => any.map(useItem))
        : undefined,
      weapons: useItems(o.usingWeapon),
      mods: useSets(o.usingWeaponMods),
      wearing: useSets(o.wearing),
      notWearing: useItems(o.notWearing),
      buildParts: useItems(o.containsAll),
      buildCategories: o.containsCategory?.length
        ? o.containsCategory.map((id: string) => {
            const name = src.items.itemCategories[id]?.name
            return tr.items[name] ?? name ?? id
          })
        : undefined,
      buildStats: stats.length ? stats : undefined,
      bodyParts: o.bodyParts?.length
        ? o.bodyParts.map((p: string) => tr.tasks[p] ?? p)
        : undefined,
      distance: o.distance?.value
        ? { value: o.distance.value, op: o.distance.compareMethod }
        : undefined,
      hours: o.timeFromHour || o.timeUntilHour
        ? [o.timeFromHour ?? 0, o.timeUntilHour ?? 0]
        : undefined,
    }
    return objective
  }

  const skillName = (id: string): string => {
    const skill = src.items.skills.find((s: Raw) => s.id === id)
    return tr.items[skill?.name] ?? id
  }

  const storyText = (text: string) => src.storyTexts?.[text] ?? text
  const bySource = new Map(rawTasks.map((t) => [pageTitle(t) ?? tr.tasks[t.name], t]))
  const quests = rawTasks.map((t): Quest => {
    const waits = src.story.quests[pageTitle(t) ?? '']
    const objectives: Objective[] = t.objectives.map(toObjective)
    const fromObjectives = objectives.flatMap((o) => o.maps)
    const fallback = t.maps?.length ? t.maps : t.map ? [typeof t.map === 'string' ? t.map : t.map.id] : []
    const r = t.finishRewards
    const failedBy: string[] = t.failConditions
      .filter((f: Raw) => f.type === 'taskStatus' && f.status?.includes('complete'))
      .map((f: Raw) => taskSlug(f.task))
    const variables: Raw[] = (t.otherRequirements ?? []).filter((q: Raw) => QUEST_COUNT_TYPES.has(q.type))
    const counts = variables.filter((q) => src.loyalty.variables[q.variableId])
      .map((q) => ({
        ...src.loyalty.variables[q.variableId]!,
        count: q.value as number,
        ...(q.quests && { among: q.quests.filter((id: string) => src.tasks.tasks[id]).map(taskSlug) as string[] }),
      }))
    const traderReqs: Quest['traderReqs'] = t.traderRequirements.map((q: Raw) => ({
      trader: traderSlug(q.trader),
      kind: q.requirementType,
      op: q.compareMethod,
      value: q.value,
    }))
    // Levels the source leaves out: implied by a count, or known from the wiki.
    const known = src.loyalty.quests[t.id]
    const implied = known ? [...counts, { trader: traderSlug(t.trader), level: known }] : counts
    for (const { trader, level } of implied) {
      if (!traderReqs.some((q) => q.trader === trader && q.kind === 'level')) {
        traderReqs.push({ trader, kind: 'level', op: '>=', value: level })
      }
    }
    return {
      id: t.siteId ?? t.id,
      slug: t.normalizedName,
      name: tr.tasks[t.name] ?? t.name,
      altName: tr.tasksAlt[t.name] ?? t.name,
      trader: traderSlug(t.trader),
      image: t.taskImageLink ?? undefined,
      wiki: t.wikiLink ?? undefined,
      level: t.minPlayerLevel ?? 0,
      faction: t.factionName,
      kappa: t.kappaRequired || undefined,
      restartable: t.restartable || undefined,
      maps: fromObjectives.length ? hideVariants(fromObjectives) : mapSlugs(fallback),
      requires: t.taskRequirements.map((q: Raw) => ({
        quest: taskSlug(q.task),
        status: q.status as PrereqStatus[],
      })),
      traderReqs,
      questCounts: counts.length ? counts : undefined,
      hiddenCondition: counts.length < variables.length || undefined,
      notes: notesOf(t.notes, waits),
      story: waits && { ...waits, text: storyText(waits.text) },
      objectives,
      failedBy: failedBy.length ? failedBy : undefined,
      fails: t.failConditions.map((f: Raw) => tr.tasks[f.description] ?? f.description),
      rewards: {
        xp: t.experience ?? 0,
        standing: r.traderStanding.map((s: Raw) => ({
          trader: traderSlug(s.trader),
          value: s.standing,
        })),
        items: r.items.map((i: Raw) => ({ item: useItem(i.item), count: i.count })),
        offers: r.offerUnlock.map((o: Raw) => ({
          trader: traderSlug(o.trader),
          level: o.level,
          item: useItem(o.item),
        })),
        crafts: r.craftUnlock.map((c: Raw) => useItem(c.item)),
        skills: r.skillLevelReward.map((s: Raw) => ({ skill: skillName(s.skill), level: s.level })),
        traders: r.traderUnlock.map(traderSlug),
      },
    }
  })

  const exists = (id: string) => Boolean(src.items.items[id] ?? src.tasks.questItems[id])
  const mapSlug = (id: string): string => src.maps.maps[id].normalizedName
  const toStep = ({ text, parent, auto, opens, before, items: list, questItem, requiredKeys, ...o }: RawStep): StoryStep => ({
    ...toObjective({
      ...o,
      description: text,
      items: list?.filter(exists).length ? list.filter(exists) : undefined,
      questItem: questItem && exists(questItem) ? questItem : undefined,
      requiredKeys: requiredKeys?.map((any) => any.filter(exists)).filter((any) => any.length),
    }),
    text: storyText(text),
    ...(src.storyTexts && !src.storyTexts[text] && { foreign: true as const }),
    parent,
    auto,
    opens: opens && { maps: opens.maps.map(mapSlug), traders: opens.traders.map(traderSlug) },
    before,
  })
  const story = src.story.chapters.map((c): Chapter => ({
    slug: c.slug,
    name: storyText(c.name),
    altName: meta.lang === 'en' ? src.storyAlt?.[c.name] ?? c.name : c.name,
    wiki: c.wiki,
    start: c.start.map(storyText),
    after: c.after.filter((slug) => src.story.chapters.some((x) => x.slug === slug)),
    groups: c.groups.map((g) => ({
      ...g,
      title: g.title && storyText(g.title),
      condition: g.condition && storyText(g.condition),
      steps: g.steps.map(toStep),
    })),
  }))

  const openers = new Map(src.story.chapters.flatMap((c) => c.groups.flatMap((g) => g.steps)
    .filter((s) => s.opens && !s.auto)
    .flatMap((s) => s.opens!.maps.map((id) => [mapSlug(id), { chapter: c.slug, id: s.id }] as const))))
  const questRef = (title: string | undefined) => {
    const task = bySource.get(title ?? '')
    return title ? { name: task ? tr.tasks[task.name] ?? task.name : title, ...(task && { slug: task.normalizedName as string }) } : undefined
  }
  /** What holds a map back, if anything. */
  const accessOf = (map: Raw): MapAccess | undefined => {
    const how = src.story.access[map.normalizedName]
    // Night Factory opens with Factory.
    const step = openers.get(map.normalizedName) ?? openers.get(MAP_VARIANTS[map.normalizedName] ?? '')
    if (!how && !step) return undefined
    return {
      step,
      quest: questRef(how?.quest),
      transitQuest: questRef(how?.transitQuest),
      transitChapter: how?.transitChapter,
      transitOnly: how?.transitOnly,
      from: hideVariants(Object.values<Raw>(src.maps.maps)
        .filter((m) => m.transits?.some((t: Raw) => t.map === map.id)).map((m) => m.normalizedName)),
    }
  }

  const stationSlug = (id: string): string => {
    const station = src.hideout[id]
    if (!station) throw new Error(`Installation inconnue : ${id}`)
    return station.normalizedName
  }
  const hideout = Object.values<Raw>(src.hideout).map((s): Station => ({
    slug: s.normalizedName,
    name: tr.hideout[s.name] ?? s.name,
    image: s.imageLink,
    levels: [...s.levels].sort((a: Raw, b: Raw) => a.level - b.level).map((l: Raw, i: number) => {
      if (l.level !== i + 1) throw new Error(`Niveaux incomplets : ${s.normalizedName}`)
      return {
        time: l.constructionTime,
        // The previous level of the same station goes without saying.
        stations: l.stationLevelRequirements
          .map((r: Raw) => ({ station: stationSlug(r.station), level: r.level }))
          .filter((r: Raw) => r.station !== s.normalizedName),
        traders: l.traderRequirements.map((r: Raw) => ({
          trader: traderSlug(r.trader), kind: r.requirementType, op: r.compareMethod, value: r.value,
        })),
        skills: l.skillRequirements.map((r: Raw) => ({ skill: tr.hideout[r.skill] ?? r.skill, level: r.level })),
        items: l.itemRequirements.map((r: Raw) => ({
          item: useItem(r.item), count: r.count, ...(r.attributes?.foundInRaid && { foundInRaid: true as const }),
        })),
      }
    }),
  })).sort((a, b) => a.name.localeCompare(b.name, meta.lang))

  const rank = (slug: string) => {
    const i = TRADER_ORDER.indexOf(slug)
    return i < 0 ? TRADER_ORDER.length : i
  }
  const usedTraders = new Set([
    ...quests.map((q) => q.trader),
    ...hideout.flatMap((s) => s.levels.flatMap((l) => l.traders.map((r) => r.trader))),
  ])
  const traders = Object.values<Raw>(src.traders)
    .filter((t) => usedTraders.has(t.normalizedName)
      || quests.some((q) => q.traderReqs.some((r) => r.trader === t.normalizedName)
        || q.rewards.standing.some((r) => r.trader === t.normalizedName)
        || q.rewards.offers.some((r) => r.trader === t.normalizedName)
        || q.rewards.traders.includes(t.normalizedName)))
    .map((t) => ({
      slug: t.normalizedName as string,
      name: tr.traders[t.name] ?? t.name,
      image: t.imageLink as string,
    }))
    .sort((a, b) => rank(a.slug) - rank(b.slug))

  const bossesOf = (map: Raw) => {
    const bosses = new Map<string, { name: string; chance: number; image: string }>()
    for (const { mob, spawnChance } of map.bosses ?? []) {
      const raw = src.maps.mobs[mob]
      if (!raw || ORDINARY_MOBS.has(raw.normalizedName)) continue
      const name = (tr.maps[raw.name] ?? raw.name).replace(/\s+/g, ' ').trim()
      const chance = Math.max(bosses.get(name)?.chance ?? 0, spawnChance)
      bosses.set(name, { name, chance, image: raw.imagePortraitLink })
    }
    return [...bosses.values()].sort((a, b) => b.chance - a.chance)
  }

  const itemIds = new Map(Object.values<Raw>(src.items.items).map((i) => [tr.itemsEn[i.name], i.id as string]))
  const optionalItem = (id: string | undefined) => (id && (src.items.items[id] || src.tasks.questItems[id]) ? useItem(id) : undefined)
  const exitContext: ExitContext = {
    maps: new Map(Object.values<Raw>(src.maps.maps).map((m) => [m.normalizedName, m])),
    bounds: Object.fromEntries(Object.entries(src.geometry).map(([slug, g]) => [slug, g.bounds])),
    wiki: src.exits,
    name: (key) => tr.maps[key] ?? key,
    english: (key) => tr.mapsEn[key] ?? key,
    mapName: (id) => {
      const target = src.maps.maps[id]
      return target && (tr.maps[target.name] ?? target.name)
    },
    toSpot,
    item: optionalItem,
    itemByName: (english) => optionalItem(itemIds.get(english)),
  }

  const usedMaps = new Set([
    ...quests.flatMap((q) => [...q.maps, ...q.objectives.flatMap((o) => o.maps)]),
    ...story.flatMap((c) => c.groups.flatMap((g) => g.steps.flatMap((s) => s.maps))),
  ])
  const maps = Object.values<Raw>(src.maps.maps)
    .filter((m) => usedMaps.has(m.normalizedName))
    .map((m) => {
      const bossZones = bossZonesOf(m, {
        mobs: src.maps.mobs,
        bounds: src.geometry[m.normalizedName]?.bounds,
        name: exitContext.name,
        english: exitContext.english,
      })
      const placed = new Set(bossZones.flatMap((z) => z.bosses.map((b) => b.name)))
      return {
        slug: m.normalizedName as string,
        name: tr.maps[m.name] ?? m.name,
        duration: m.raidDuration as number,
        ...(!drawn.has(m.normalizedName) && { undrawn: true as const }),
        bosses: bossesOf(m).map((b) => ({ ...b, ...(drawn.has(m.normalizedName) && !placed.has(b.name) && { roams: true as const }) })),
        bossZones,
        access: accessOf(m),
        accessKeys: (m.accessKeys ?? []).map(useItem),
        exits: exitsOf(m, exitContext),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name, meta.lang))

  const order = new Map(traders.map((t, i) => [t.slug, i]))
  quests.sort((a, b) =>
    order.get(a.trader)! - order.get(b.trader)!
    || a.level - b.level
    || a.name.localeCompare(b.name, meta.lang, { numeric: true }))

  return { meta, traders, maps, items, quests, hideout, story }
}
