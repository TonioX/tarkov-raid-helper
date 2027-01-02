import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { arrange } from '../scripts/gear.ts'
import { compare, countIn, mapsIn, outdatedTwins, questsFromWiki, withCorrections, NO_CORRECTIONS, type Index } from '../scripts/corrections.ts'
import { withoutRetired } from '../scripts/retired.ts'
import { hideVariants, placeable } from '../scripts/transform.ts'
import { bossZonesOf, type BossContext } from '../scripts/bosses.ts'
import { exitsFromWiki, exitsOf, type ExitContext } from '../scripts/exits.ts'
import { rememberPlaces, withPlaces } from '../scripts/places.ts'
import { pagesOf } from '../scripts/wiki.ts'
import { hasQuest, isAvailable, isLocked, situation, type Profile } from '../src/domain/availability.ts'
import { filterQuests, forFaction, type Progress } from '../src/domain/filter.ts'
import { ancestors, buildGraph, descendants, findCycle, requiredCompletions } from '../src/domain/graph.ts'
import { keyNeeds, questNeeds, sumNeeds } from '../src/domain/needs.ts'
import geometries from '../src/data/map-geometry.json'
import { contains, floorOf, rotate, type MapGeometry } from '../src/domain/geometry.ts'
import { builtLevel, countLevels, hideoutNeeds, nextLevel, startLevel } from '../src/domain/hideout.ts'
import { fromFile, sanitize, toFile, type Saved } from '../src/domain/save.ts'
import { clash, type GearData, type GearItem, type Slot } from '../src/domain/gear.ts'
import { planRaid, suggestQuests, wearOptions } from '../src/domain/raid.ts'
import { cheapest, decodeKit, encodeKit, requirementsOf, rollKit, rulesOf, seedOf, stow, type Loadout, type Style } from '../src/domain/roll.ts'
import { bestOffer } from '../src/domain/raid.ts'
import { missingOf, withHeld } from '../src/domain/stock.ts'
import { luggageOf, parcelsOf } from '../src/domain/luggage.ts'
import { pack, type Size } from '../src/domain/pack.ts'
import { objectivesOn } from '../src/domain/spots.ts'
import { penetrationChance, powerLeft, speedsAt } from '../src/domain/ballistics.ts'
import {
  blockers, closestPreset, decodeBuild, encodeBuild, missing, mount, mounted, partAt, statsOf, type Arsenal, type ArsenalNames,
} from '../src/domain/weapon.ts'
import type { Dataset, Objective, PrereqStatus, Quest, Station, StationLevel } from '../src/domain/types.ts'

const objective = (o: Partial<Objective>): Objective =>
  ({ id: Math.random().toString(36), type: 'giveItem', text: '', maps: [], ...o })

const quest = (slug: string, q: Partial<Quest> = {}): Quest => ({
  id: `id-${slug}`, slug, name: slug, altName: slug, trader: 'prapor', level: 0, faction: 'Any',
  maps: [], requires: [], traderReqs: [], objectives: [], fails: [],
  rewards: { xp: 0, standing: [], items: [], offers: [], crafts: [], skills: [], traders: [] },
  ...q,
})
const after = (slug: string, status: PrereqStatus[] = ['complete']) => ({ quest: slug, status })

describe('needs', () => {
  it('counts find-then-hand-over once, and keeps the hand-over', () => {
    const uses = questNeeds(quest('a', { objectives: [
      objective({ type: 'findItem', items: ['x'], count: 3, foundInRaid: true }),
      objective({ type: 'giveItem', items: ['x'], count: 3, foundInRaid: true }),
    ] }))
    expect(uses.map((u) => [u.kind, u.count])).toEqual([['hand', 3]])
  })

  it('keeps a find objective that is never handed over', () => {
    const uses = questNeeds(quest('a', { objectives: [
      objective({ type: 'findItem', items: ['x'] }),
      objective({ type: 'giveItem', items: ['y'] }),
    ] }))
    expect(uses.map((u) => u.kind)).toEqual(['find', 'hand'])
  })

  it('ignores optional objectives', () => {
    expect(questNeeds(quest('a', { objectives: [objective({ items: ['x'], optional: true })] }))).toEqual([])
  })

  it('sums across quests and separates the found-in-raid share', () => {
    const uses = [
      quest('a', { objectives: [objective({ items: ['x'], count: 2, foundInRaid: true })] }),
      quest('b', { objectives: [objective({ items: ['x'], count: 5 })] }),
    ].flatMap(questNeeds)
    expect(sumNeeds(uses)).toMatchObject([{ total: 7, foundInRaid: 2 }])
  })

  it('merges repeated requests of one quest without touching the source', () => {
    const uses = questNeeds(quest('a', { objectives: [objective({ items: ['x'] }), objective({ items: ['x'], count: 2 })] }))
    expect(sumNeeds(uses)).toMatchObject([{ total: 3, uses: [{ count: 3 }] }])
    expect(uses.map((u) => u.count)).toEqual([1, 2])
  })

  it('never merges alternatives with a precise item', () => {
    const uses = questNeeds(quest('a', { objectives: [
      objective({ items: ['x', 'y'] }), objective({ items: ['y', 'x'] }), objective({ items: ['x'] }),
    ] }))
    expect(sumNeeds(uses).map((n) => [n.key, n.total])).toEqual([['x+y', 2], ['x', 1]])
  })

  it('lists a key once per quest', () => {
    const a = quest('a')
    const o = objective({ keys: [['k1'], ['k2', 'k3']] })
    expect(keyNeeds([{ quest: a, objectives: [o, o] }]).map((k) => [k.key, k.quests.length]))
      .toEqual([['k1', 1], ['k2+k3', 1]])
  })
})

describe('graph', () => {
  const quests = [
    quest('a'),
    quest('b', { requires: [after('a')] }),
    quest('c', { requires: [after('b')] }),
    quest('d', { requires: [after('c'), after('a')] }),
    quest('e', { requires: [after('b', ['failed'])] }),
  ]
  const graph = buildGraph(quests)

  it('walks both ways', () => {
    expect([...ancestors(graph, 'd')].sort()).toEqual(['a', 'b', 'c'])
    expect([...descendants(graph, 'b')].sort()).toEqual(['c', 'd', 'e'])
  })
  it('does not complete a quest that must be failed', () => {
    expect([...requiredCompletions(graph, 'e')]).toEqual([])
  })
  it('detects cycles', () => {
    expect(findCycle(quests)).toBeNull()
    expect(findCycle([quest('x', { requires: [after('y')] }), quest('y', { requires: [after('x')] })])).toEqual(['x', 'y'])
  })
})

describe('filter', () => {
  const quests = [
    quest('a', { name: 'Épicerie du Coin', altName: 'Corner Shop', maps: ['customs'] }),
    quest('b', { faction: 'BEAR' }),
  ]
  it('searches both languages without accents', () => {
    expect(filterQuests(quests, { search: 'coin epicerie' }, {})).toHaveLength(1)
    expect(filterQuests(quests, { search: 'SHOP' }, {})).toHaveLength(1)
  })
  it('filters by progress, map and faction', () => {
    expect(filterQuests(quests, { status: 'open' }, { 'id-a': 'done' }).map((q) => q.slug)).toEqual(['b'])
    expect(filterQuests(quests, { map: 'toutes' }, {}).map((q) => q.slug)).toEqual(['b'])
    expect(forFaction(quests, 'USEC').map((q) => q.slug)).toEqual(['a'])
  })
})

describe('geometry', () => {
  it('drops the spots of maps nobody has drawn yet', () => {
    const [known, fresh] = [{ map: 'woods', x: 1, y: 0, z: 1 }, { map: 'new-map', x: 1, y: 0, z: 1 }]
    expect(placeable([known, fresh], ['woods', 'new-map'], new Set(['woods']))).toEqual([known])
    expect(placeable([fresh], ['new-map'], new Set(['woods']))).toBeUndefined()
  })
  const map = {
    floors: [
      { name: { fr: 'étage', en: 'floor' }, source: 'a', extents: [{ height: [3, 6], bounds: [[[10, 10], [0, 0]]] }] },
      { name: { fr: 'cave', en: 'cellar' }, source: 'b', extents: [{ height: [-100, -1] }] },
    ],
  } as unknown as MapGeometry
  const spot = (x: number, y: number, z: number) => ({ map: 'm', x, y, z })
  it('finds the floor from height and building', () => {
    expect(floorOf(map, spot(5, 4, 5))).toBe(0)
    expect(floorOf(map, spot(50, 4, 5))).toBe(-1)
    expect(floorOf(map, spot(50, -4, 5))).toBe(1)
  })
  it('rotates like the source maps', () => {
    const [x, y] = rotate(2, 3, 90)
    expect([Math.round(x), Math.round(y)]).toEqual([-3, 2])
  })
})

it('hides a map variant only when its base is present', () => {
  expect(hideVariants(['ground-zero', 'ground-zero-21'])).toEqual(['ground-zero'])
  expect(hideVariants(['night-factory'])).toEqual(['night-factory'])
})

const load = (lang: string): Dataset => JSON.parse(readFileSync(`public/data/quests.${lang}.json`, 'utf8'))

describe.each(['fr', 'en'])('generated dataset (%s)', (lang) => {
  const data = load(lang)
  it('explains nearly every internal condition with a trader loyalty level', () => {
    // New quests may take a few days to reach the wiki: the site flags those.
    expect(data.quests.filter((q) => q.hiddenCondition).length).toBeLessThan(25)
    const counted = data.quests.filter((q) => q.questCounts)
    expect(counted.length).toBeGreaterThan(100)
    for (const q of counted) {
      for (const c of q.questCounts!) {
        expect(c.trader).toBe(q.trader)
        expect(q.traderReqs).toContainEqual({ trader: c.trader, kind: 'level', op: '>=', value: c.level })
      }
    }
  })
  it('is in the right language', () => expect(data.meta.lang).toBe(lang))
  it('is PvE', () => expect(data.meta.gameMode).toBe('pve'))
  it('places every spot on its map, exits being allowed just past the edge', () => {
    const MARGIN = 20
    const near = ([a, b]: MapGeometry['bounds'], s: { x: number; z: number }) =>
      [-MARGIN, MARGIN].some((dx) => [-MARGIN, MARGIN].some((dz) => contains([a, b], s.x + dx, s.z + dz)))
    const maps = geometries as unknown as Record<string, MapGeometry>
    const outside = data.quests.flatMap((q) => q.objectives.flatMap((o) => (o.spots ?? [])
      .filter((s) => !maps[s.map] || !near(maps[s.map]!.bounds, s))
      .map((s) => `${q.slug} ${s.map} ${s.x},${s.z}`)))
    expect(outside).toEqual([])
  })
  it('gives a way out of every drawn map with raids', () => {
    const exits = data.maps.flatMap((m) => m.exits.map((e) => ({ ...e, on: m.slug })))
    expect(exits.length).toBeGreaterThan(150)
    for (const slug of ['customs', 'woods', 'factory', 'shoreline', 'reserve', 'the-lab']) {
      expect(exits.some((e) => e.on === slug && e.side !== 'scav' && e.side !== 'transit')).toBe(true)
    }
    for (const e of exits) {
      expect(e.spot.map).toBe(e.on)
      for (const id of [e.cost?.item, ...(e.keys ?? [])]) if (id) expect(data.items[id]).toBeDefined()
    }
  })
  it('places the bosses of the maps they are known for', () => {
    const at = (slug: string) => data.maps.find((m) => m.slug === slug)!
    for (const [slug, name] of [['customs', 'Reshala'], ['woods', 'Shturman'], ['interchange', 'Killa'], ['reserve', 'Glukhar'], ['streets-of-tarkov', 'Kaban']] as const) {
      expect(at(slug).bossZones.some((z) => z.bosses.some((b) => b.name === name))).toBe(true)
    }
    for (const m of data.maps) for (const z of m.bossZones) {
      expect(z.places.length).toBeGreaterThan(0)
      for (const b of z.bosses) expect(b.chance > 0 && b.chance <= (b.total ?? 1)).toBe(true)
    }
    expect(at('customs').bosses.find((b) => b.name === 'Partisan')?.roams).toBe(true)
  })
  it('has no dangling reference', () => {
    const slugs = new Set(data.quests.map((q) => q.slug))
    const maps = new Set(data.maps.map((m) => m.slug))
    const traders = new Set(data.traders.map((t) => t.slug))
    for (const q of data.quests) {
      expect(traders.has(q.trader)).toBe(true)
      for (const r of q.requires) expect(slugs.has(r.quest)).toBe(true)
      for (const o of q.objectives) {
        for (const m of o.maps) expect(maps.has(m)).toBe(true)
        for (const i of [...(o.items ?? []), ...(o.keys ?? []).flat(), ...(o.weapons ?? [])]) expect(data.items[i]).toBeDefined()
      }
    }
  })
})

it('offers the same quests in both languages, only the words differ', () => {
  const [fr, en] = [load('fr'), load('en')]
  const facts = (d: Dataset) => new Map(d.quests.map((q) =>
    [q.id, [q.slug, q.level, q.maps, q.requires, q.objectives.map((o) => [o.id, o.count, o.items, o.spots])]]))
  expect(facts(en)).toEqual(facts(fr))
  const enNames = new Map(en.quests.map((q) => [q.id, q.name]))
  expect(fr.quests.every((q) => q.altName === enNames.get(q.id))).toBe(true)
})

describe('availability', () => {
  const none: Profile = { level: 1, loyalty: {}, reputation: {} }
  const level = (value: number) => ({ trader: 'prapor', kind: 'level', op: '>=', value })
  const at = (quests: Quest[], profile: Partial<Profile>, progress: Progress = {}, faction: 'all' | 'BEAR' | 'USEC' = 'all') =>
    situation({ ...none, ...profile }, progress, faction, buildGraph(quests))

  it('checks player and trader levels', () => {
    const q = quest('a', { level: 10, traderReqs: [level(2)] })
    expect(isAvailable(at([q], { level: 10 }), q)).toBe(false)
    expect(isAvailable(at([q], { level: 9, loyalty: { prapor: 2 } }), q)).toBe(false)
    expect(isAvailable(at([q], { level: 10, loyalty: { prapor: 2 } }), q)).toBe(true)
  })
  it('checks reputation both ways', () => {
    const q = quest('a', { traderReqs: [{ trader: 'fence', kind: 'reputation', op: '<=', value: -1 }] })
    expect(isAvailable(at([q], {}), q)).toBe(false)
    expect(isAvailable(at([q], { reputation: { fence: -1.5 } }), q)).toBe(true)
  })
  it('counts completed quests of the right level only', () => {
    const q = quest('q', { traderReqs: [level(1)], questCounts: [{ trader: 'prapor', level: 1, count: 1 }] })
    const all = [q, quest('one', { traderReqs: [level(1)] }), quest('two', { traderReqs: [level(2)] })]
    expect(isAvailable(at(all, {}, { 'id-two': 'done' }), q)).toBe(false)
    expect(isAvailable(at(all, {}, { 'id-one': 'active' }), q)).toBe(false)
    expect(isAvailable(at(all, {}, { 'id-one': 'done' }), q)).toBe(true)
  })
  it('follows prerequisite status, faction and incompatible quests', () => {
    const bear = quest('bear', { faction: 'BEAR' })
    const q = quest('q', { requires: [after('bear')], failedBy: ['rival'] })
    const all = [bear, q, quest('rival')]
    expect(hasQuest(at(all, {}, {}, 'BEAR'), after('bear'))).toBe(false)
    expect(hasQuest(at(all, {}, {}, 'USEC'), after('bear'))).toBe(true)
    expect(hasQuest(at(all, {}, { 'id-bear': 'active' }), after('bear', ['active']))).toBe(true)
    expect(isAvailable(at(all, {}, { 'id-bear': 'done' }), q)).toBe(true)
    expect(isAvailable(at(all, {}, { 'id-bear': 'done', 'id-rival': 'done' }), q)).toBe(false)
  })
  it('waits for the trader to be unlocked', () => {
    const intro = quest('intro')
    intro.rewards.traders = ['jaeger']
    const q = quest('q', { trader: 'jaeger' })
    const all = [intro, q, quest('other', { trader: 'jaeger' })]
    expect(isAvailable(at(all, {}), q)).toBe(false)
    expect(isAvailable(at(all, {}, { 'id-intro': 'done' }), q)).toBe(true)
    expect(isAvailable(at(all, {}, { 'id-other': 'active' }), q)).toBe(true)
    expect(isAvailable(at(all, { loyalty: { jaeger: 2 } }), q)).toBe(true)
  })
  it('never locks a started quest', () => {
    const q = quest('a', { level: 50 })
    expect(isLocked(at([q], {}), q)).toBe(true)
    expect(isLocked(at([q], {}, { 'id-a': 'active' }), q)).toBe(false)
  })

  it.each(['BEAR', 'USEC'] as const)('lets a maxed %s player reach every quest', (faction) => {
    const data = load('fr')
    const mine = forFaction(data.quests, faction)
    // Incompatible quests cannot all be done, so exclusions are left out here.
    const graph = buildGraph(data.quests.map((q) => ({ ...q, failedBy: undefined })))
    // Traders to unlock start at level 1, or their level would prove them unlocked.
    const loyalty = Object.fromEntries(data.traders.filter((t) => !graph.traderUnlocks.has(t.slug)).map((t) => [t.slug, 4]))
    const progress: Progress = {}
    for (let before = -1; before !== Object.keys(progress).length;) {
      before = Object.keys(progress).length
      for (const [trader, by] of graph.traderUnlocks) if (by.some((q) => progress[q.id])) loyalty[trader] = 4
      const reachable = [-10, 10].map((fence) =>
        situation({ level: 79, loyalty, reputation: { fence } }, progress, faction, graph))
      for (const q of mine) {
        if (reachable.some((s) => isAvailable(s, graph.bySlug.get(q.slug)!))) progress[q.id] = 'done'
      }
    }
    expect(mine.filter((q) => !progress[q.id]).map((q) => q.slug)).toEqual([])
  })
})

describe('hideout', () => {
  const level = (l: Partial<StationLevel> = {}): StationLevel =>
    ({ time: 0, stations: [], traders: [], skills: [], items: [], ...l })
  const station = (slug: string, levels: StationLevel[]): Station => ({ slug, name: slug, image: '', levels })
  const vents = station('vents', [
    level({ items: [{ item: 'x', count: 2 }] }),
    level({ items: [{ item: 'x', count: 3, foundInRaid: true }], traders: [{ trader: 'ragman', kind: 'level', op: '>=', value: 2 }] }),
  ])
  const stash = station('stash', [level(), level({ items: [{ item: 'y', count: 1 }], stations: [{ station: 'vents', level: 1 }] })])
  const all = [vents, stash]
  const at = (loyalty: Record<string, number> = {}) =>
    situation({ level: 1, loyalty, reputation: {} }, {}, 'all', buildGraph([]))

  it('starts with the levels that ask for nothing, and stays within bounds', () => {
    expect([startLevel(vents), startLevel(stash)]).toEqual([0, 1])
    expect(builtLevel(stash, { stash: -3 })).toBe(1)
    expect(builtLevel(vents, { vents: 99 })).toBe(2)
    expect(countLevels(all, { vents: 1 })).toEqual({ built: 2, total: 4 })
  })
  it('only asks for the levels left to build', () => {
    expect(hideoutNeeds(vents, {}).map((u) => [u.level, u.count])).toEqual([[1, 2], [2, 3]])
    expect(hideoutNeeds(vents, { vents: 1 }).map((u) => [u.level, u.count])).toEqual([[2, 3]])
    expect(hideoutNeeds(vents, { vents: 2 })).toEqual([])
  })
  it('checks other stations and traders before a level can be built', () => {
    expect(nextLevel(stash, all, {}, at())?.ready).toBe(false)
    expect(nextLevel(stash, all, { vents: 1 }, at())?.ready).toBe(true)
    expect(nextLevel(vents, all, { vents: 1 }, at())?.ready).toBe(false)
    expect(nextLevel(vents, all, { vents: 1 }, at({ ragman: 2 }))?.ready).toBe(true)
    expect(nextLevel(vents, all, { vents: 2 }, at())).toBeNull()
  })
  it('adds up with quests on the same line', () => {
    const uses = [...questNeeds(quest('a', { objectives: [objective({ items: ['x'], count: 4 })] })), ...hideoutNeeds(vents, {})]
    expect(sumNeeds(uses)).toMatchObject([{ total: 9, foundInRaid: 3, uses: [{ count: 4 }, { level: 1 }, { level: 2 }] }])
  })
  it('can be built entirely, in both languages, with known items', () => {
    for (const lang of ['fr', 'en']) {
      const data: Dataset = JSON.parse(readFileSync(`public/data/quests.${lang}.json`, 'utf8'))
      for (const s of data.hideout) {
        for (const r of s.levels.flatMap((l) => l.items)) expect(data.items[r.item], r.item).toBeDefined()
        for (const r of s.levels.flatMap((l) => l.traders)) expect(data.traders.some((x) => x.slug === r.trader)).toBe(true)
      }
      const levels: Record<string, number> = {}
      const now = at(Object.fromEntries(data.traders.map((x) => [x.slug, 4])))
      for (let moved = true; moved;) {
        moved = false
        for (const s of data.hideout) {
          const next = nextLevel(s, data.hideout, levels, now)
          if (next?.ready) { levels[s.slug] = next.level; moved = true }
        }
      }
      const { built, total } = countLevels(data.hideout, levels)
      expect(built).toBe(total)
    }
  })
})

describe('retired quests', () => {
  const task = (id: string, t: object = {}) =>
    ({ id, taskRequirements: [], failConditions: [], finishRewards: { offerUnlock: [] }, ...t })
  it('disappear, along with every mention of them', () => {
    const { tasks } = withoutRetired({ tasks: {
      old: task('old'),
      next: task('next', { taskRequirements: [{ task: 'old' }], failConditions: [{ type: 'taskStatus', task: 'old' }] }),
    } }, { items: {} }, ['old'])
    expect(tasks.tasks).toEqual({ next: task('next') })
  })
  it('hand their trader offers to the quests that now give them', () => {
    const gives = { finishRewards: { offerUnlock: [{ item: 'gun', trader: 'skier' }] } }
    const offer = { trader: 'skier', taskUnlock: 'old' }
    const { items } = withoutRetired(
      { tasks: { old: task('old', gives), a: task('a', gives), b: task('b', gives), c: task('c') } },
      { items: { gun: { id: 'gun', buyFromTrader: [offer, { trader: 'fence' }] }, lost: { id: 'lost', buyFromTrader: [offer] } } }, ['old'])
    expect(items.items.gun.buyFromTrader).toEqual([
      { trader: 'skier', taskUnlock: 'a' }, { trader: 'skier', taskUnlock: 'b' }, { trader: 'fence' },
    ])
    expect(items.items.lost.buyFromTrader).toEqual([])
  })
  it('are absent from the site data, offers included', () => {
    const { retired } = JSON.parse(readFileSync('scripts/loyalty.json', 'utf8'))
    const { quests } = load('en')
    expect(quests.filter((q) => retired.includes(q.id))).toEqual([])
    expect(quests.some((q) => q.slug === 'rite-of-passage')).toBe(false)
    const slugs = new Set(quests.map((q) => q.slug))
    const gear: GearData = JSON.parse(readFileSync('public/data/gear.fr.json', 'utf8'))
    const arsenal: Arsenal = JSON.parse(readFileSync('public/data/arsenal.json', 'utf8'))
    const offers = [...gear.items, ...arsenal.weapons, ...arsenal.parts, ...arsenal.ammo].flatMap((i) => i.offers ?? [])
    expect(offers.filter((o) => o.quest && !slugs.has(o.quest))).toEqual([])
  })
})

describe('wiki answers', () => {
  it('follows renamed pages and leaves missing ones empty', () => {
    const query = {
      redirects: [{ from: 'Old', to: 'New' }],
      pages: [{ title: 'New', revisions: [{ slots: { main: { content: 'text' } } }] }, { title: 'Gone', missing: true }],
    }
    expect(pagesOf(query, ['Old', 'Gone'])).toEqual([['Old', { title: 'New', text: 'text' }], ['Gone', { title: 'Gone', text: '' }]])
  })
  it('accepts a batch made of links to other languages only', () =>
    expect(pagesOf({ interwiki: [{ title: 'zh:任務', iw: 'zh' }] }, ['zh:任務'])).toEqual([['zh:任務', { title: 'zh:任務', text: '' }]]))
  it('refuses a broken answer', () => {
    expect(() => pagesOf(undefined, ['Debut'])).toThrow()
    expect(() => pagesOf({}, ['Debut'])).toThrow()
  })
})

describe('places of quest items', () => {
  const tasks = (...xs: number[]) => ({ t: { objectives: [
    { id: 'o', possibleLocations: xs.length ? [{ map: 'm', positions: xs.map((x) => ({ x, y: 0, z: 0 })) }] : [] },
    { id: 'other' },
  ] } })
  const known = rememberPlaces({}, tasks(1, 10, 20))
  const xs = (places: typeof known) => places.o!.m!.map(([x]) => x)
  it('keeps the places the source loses', () => {
    expect(xs(rememberPlaces(known, tasks(10)))).toEqual([1, 10, 20])
    expect(xs(rememberPlaces(known, tasks()))).toEqual([1, 10, 20])
  })
  it('trusts a single new place nearby without forgetting the others', () =>
    expect(xs(rememberPlaces(known, tasks(50)))).toEqual([1, 10, 20, 50]))
  it('adds a new place, without repeating a known one', () =>
    expect(xs(rememberPlaces(known, tasks(10.5, 30)))).toEqual([1, 10, 20, 30]))
  it('keeps neighbours apart but not repeats', () => expect(xs(rememberPlaces({}, tasks(1, 1.5, 1)))).toEqual([1, 1.5]))
  it('follows an item moved elsewhere', () => expect(xs(rememberPlaces(known, tasks(500, 600)))).toEqual([500, 600]))
  it('gives them back to the quests', () => {
    const { t } = withPlaces(tasks(), known)
    expect(t.objectives[0].possibleLocations).toEqual([{ map: 'm', positions: [1, 10, 20].map((x) => ({ x, y: 0, z: 0 })) }])
    expect(t.objectives[0].maps).toEqual(['m'])
    expect(t.objectives[1]).toEqual({ id: 'other' })
  })
})

describe('boss zones', () => {
  const mob = (normalizedName: string) => ({ name: normalizedName, normalizedName, imagePortraitLink: normalizedName })
  const context: BossContext = {
    mobs: Object.fromEntries(['reshala', 'guard', 'knight', 'raider', 'bear', 'tagilla'].map((m) => [m, mob(m)])),
    bounds: [[0, 0], [100, 100]],
    name: (k) => k, english: (k) => (k === 'BotZone' ? 'Any scav spawn' : k),
  }
  const at = (spawnKey: string, chance: number, ...xs: number[]) =>
    ({ name: spawnKey, spawnKey, chance, positions: xs.map((x) => ({ x, y: 0, z: 5 })) })
  const boss = (id: string, spawnChance: number, spawnLocations: object[], more = {}) =>
    ({ mob: id, spawnChance, spawnLocations, spawnTime: -1, escorts: [], ...more })
  const zones = bossZonesOf({ bosses: [
    boss('reshala', 0.8, [at('Dorms', 0.5, 30, 10, 900), at('Fort', 0.5, 50)], { escorts: [{ mob: 'guard', amount: [{ count: 2 }, { count: 4 }] }] }),
    boss('knight', 0.5, [at('Fort', 1, 50)]),
    boss('raider', 0.3, [at('Zone12', 1, 60)], { spawnTrigger: 'Switch' }),
    boss('raider', 0.2, [at('Zone12', 1, 60)], { spawnTime: 600 }),
    boss('bear', 1, [at('Dorms', 1, 10)]),
    boss('tagilla', 1, [at('BotZone', 1, 10)]),
    boss('unknown', 1, [at('Dorms', 1, 10)]),
  ] }, context)
  it('groups bosses by place and shares their chance', () => {
    expect(zones.map((z) => [z.name, z.bosses.map((b) => [b.name, b.chance, b.total])])).toEqual([
      ['Dorms', [['reshala', 0.4, 0.8]]], ['Fort', [['knight', 0.5, undefined], ['reshala', 0.4, 0.8]]], [undefined, [['raider', 0.3, undefined]]],
    ])
    expect(zones[0]!.bosses[0]!.guards).toEqual([{ name: 'guard', min: 2, max: 4 }])
  })
  it('keeps the places on the map, in a stable order', () => expect(zones[0]!.places).toEqual([[10, 0, 5], [30, 0, 5]]))
  it('prefers a known time to a trigger', () => expect(zones[2]!.bosses[0]).toMatchObject({ groups: 2, delay: 10, triggered: true }))
  it('waits for the drawing', () => expect(bossZonesOf({ bosses: [] }, { ...context, bounds: undefined })).toEqual([]))
})

describe('extracts', () => {
  const page = `==Extractions==
{| class="wikitable"
!Extraction
!Name
!Faction
!Always available
!Single-Use
!Requirements
!Notes
|-
![[File:A.png|240px]]
! style="text-align: left;" |Old Station
|All
|PMC: <font color="red">✘</font><br/>Scav: <font color="green">✔</font>
|✘
|Green flares = Open for PMCs
|In the basement.
|-
![[File:B.png|240px]]
! style="text-align: left;" |Bunker's Door
|PMC
|<font color="green">✔</font>
|✘
|Activate lever<br/>+[[File:K.png|link=Bunker key]]
|
|-
![[File:C.png|240px]]
! style="text-align: left;" |Secret Path
|All
|✔
|✘
|[[File:N.png|link=Note]] [[Note]]
|}
==Maps==`
  const wiki = exitsFromWiki(page)
  it('reads the table of the wiki', () => {
    expect(wiki).toEqual({
      oldstation: { sides: ['pmc', 'scav'], uncertain: ['pmc'], needs: ['signal'], keys: [] },
      bunkersdoor: { sides: ['pmc'], uncertain: [], needs: ['switch'], keys: ['Bunker key'] },
      secretpath: { sides: ['pmc', 'scav'], uncertain: [], needs: [], keys: [] },
    })
  })
  const way = (name: string, faction: string | undefined, x: number, more = {}) =>
    ({ name, faction, position: { x, y: 0, z: 5 }, ...more })
  const base = { id: '1', normalizedName: 'factory', extracts: [
    way('Old Station', 'pmc', 1), way('Old Station', 'scav', 9), way("Bunker's Door", 'pmc', 5),
    way('Secret Path', 'pmc', 6, { transferItem: { item: 'gone', count: 1 } }), way('Gone', 'scav', 7), way('Neighbour', 'pmc', 12),
  ], transits: [{ map: '2', position: { x: 15, y: 0, z: 5 } }, { map: 'unknown', position: { x: 2, y: 0, z: 5 } }] }
  const night = { id: '3', normalizedName: 'night-factory', extracts: [way('Old Station', undefined, 8), way('Old Station', undefined, 2)] }
  const context: ExitContext = {
    maps: new Map([['factory', base], ['night-factory', night]]),
    bounds: { factory: [[0, 0], [10, 10]], 'night-factory': [[0, 0], [10, 10]] },
    wiki: { factory: wiki },
    name: (k) => k, english: (k) => k, mapName: (id) => (id === '2' ? 'Woods' : undefined),
    toSpot: (map, p) => ({ map, ...p }), item: (id) => (id === 'gone' ? undefined : id), itemByName: (n) => n,
  }
  const found = exitsOf(base, context)
  const named = (name: string) => found.filter((e) => e.name === name)
  it('joins both sources', () => {
    expect(named('Old Station').map((e) => [e.side, e.uncertain, e.needs])).toEqual([['pmc', true, ['signal']], ['scav', undefined, undefined]])
    expect(named("Bunker's Door")[0]).toMatchObject({ side: 'pmc', keys: ['Bunker key'], needs: ['switch'] })
    expect(named('Secret Path')[0]!.side).toBe('shared')
  })
  it('survives an unknown item or map', () => {
    expect(named('Secret Path')[0]!.cost).toBeUndefined()
    expect(found.filter((e) => e.side === 'transit').map((e) => e.name)).toEqual(['Woods'])
  })
  it('flags what the wiki ignores and drops the exits of other maps', () => {
    expect(named('Gone')[0]!.unlisted).toBe(true)
    expect(named('Neighbour')).toEqual([])
  })
  it('reads the side of a variant on its base map', () => 
    expect(exitsOf(night, context).map((e) => [e.side, e.spot.x])).toEqual([['pmc', 2], ['scav', 8]]))
  it('waits for the drawing', () => expect(exitsOf(base, { ...context, bounds: {} })).toEqual([]))
})

describe('corrections', () => {
  const index: Index = {
    maps: new Map([['The Lab', 'lab'], ['The Labyrinth', 'maze'], ['Woods', 'woods'], ['Customs', 'customs'], ['Shoreline', 'shore']]),
    traders: new Map([['Mechanic', 'mech'], ['Skier', 'ski']]),
    item: (title) => (title === 'Bolt' ? { ids: ['bolt'], quest: false } : undefined),
  }
  const page = (objectives: string, box = '') =>
    `{{Infobox quest\n|given by =[[Mechanic]]\n${box}\n}}\n==Objectives==\n${objectives}\n\n==Rewards==\n* +1,500 [[EXP]]\n* [[Skier]] Rep '''+0.1'''\n* 3× [[Bolt]]\n** 9× [[Bolt]]\n`
  const source = (id: string, objectives: object[], more = {}) => ({
    id, name: `${id} name`, normalizedName: id, trader: 'mech', factionName: 'Any', taskRequirements: [], failConditions: [], objectives, ...more,
  })
  const en = { 'a name': 'A', t1: 'Eliminate 20 PMCs with an AK on Customs', t2: 'Eliminate Scavs on Woods' }
  const items = { items: { bolt: {} } }

  it('reads the maps of a sentence, not the ones it points to', () => {
    expect(mapsIn('Mark the Woods transit on [[Customs]]', index.maps)).toEqual(['Customs'])
    expect(mapsIn('Use the transit from [[Woods]] to [[Customs]] (In one raid)', index.maps)).toEqual(['Woods'])
    expect(mapsIn('Go to [[Woods]] or [[Shoreline]]', index.maps)).toEqual(['Woods', 'Shoreline'])
    expect(mapsIn('Inside The Labyrinth', index.maps)).toEqual(['The Labyrinth'])
  })
  it('reads quantities, not numbers inside names', () => {
    expect(countIn('* Hand over the 4 found [[Found in raid|in raid]] rifles')).toBe(4)
    expect(countIn('* Hand over 1,000,000 [[Roubles|RUB]]')).toBe(1_000_000)
    expect(countIn('* Hand over the item: 6-STEN battery')).toBeUndefined()
    expect(countIn('* Find 3-(b-TG) stimulant')).toBeUndefined()
  })
  it('replace wrong maps, unless the game itself placed the objective', () => {
    const wiki = page('* Eliminate 20 PMCs with an [[AK]] on [[Woods]] or [[Shoreline]]')
    const o = { id: 'o', description: 't1', count: 20, maps: ['customs'] }
    expect(compare(source('a', [o]), wiki, en, index).change.objectives).toEqual({
      o: { maps: ['woods', 'shore'], text: 'Eliminate 20 PMCs with an AK on Woods or Shoreline' },
    })
    const placed = compare(source('a', [{ ...o, zones: [{}] }]), wiki, en, index)
    expect(placed.change).toEqual({})
    expect(placed.review).toHaveLength(1)
  })
  it('only report a different quantity', () => {
    const { change, review } = compare(source('a', [{ id: 'o', description: 't2', count: 3, maps: ['woods'] }]),
      page('* Eliminate 5 [[Scavs]] on [[Woods]]'), en, index)
    expect(change).toEqual({})
    expect(review).toHaveLength(1)
  })
  it('spot the outdated twin of a quest, never both', () => {
    const twin = (id: string, count: number) => source(id, [{ id: `${id}o`, description: 't2', count, maps: ['woods'] }])
    const wiki = page('* Eliminate 5 [[Scavs]] on [[Woods]]')
    expect(outdatedTwins([twin('a', 5), twin('b', 8)], wiki, en, index)).toEqual(['b'])
    expect(outdatedTwins([twin('a', 7), twin('b', 8)], wiki, en, index)).toEqual([])
  })

  const chain = () => questsFromWiki([
    { title: 'First', page: page('* Find the item [[Found in raid|in raid]]: [[Bolt]]\n* Hand over the [[Bolt|item]]') },
    { title: 'Last', page: page('* Eliminate 5 [[Scavs]] on [[Woods]]', '|previous =[[First]]<br/>or<br/>Accept [[A]]\n|PMC level =PvP: 30<br/>PvE: 20') },
  ], new Map([['A', 'a']]), [], index)

  it('build the missing quests from the wiki', () => {
    const [first, last, other] = chain()
    expect(first).toMatchObject({ id: 'wiki:first', trader: 'mech', experience: 1500, finishRewards: { items: [{ item: 'bolt', count: 3 }], traderStanding: [{ trader: 'ski', standing: 0.1 }] } })
    expect(first.objectives.map((o: any) => [o.type, o.items, o.foundInRaid])).toEqual([['findItem', ['bolt'], true], ['giveItem', ['bolt'], true]])
    expect(last).toMatchObject({ minPlayerLevel: 20, taskRequirements: [{ task: 'wiki:first', status: ['complete'] }], objectives: [{ type: 'shoot', count: 5, maps: ['woods'] }] })
    expect(other).toMatchObject({ id: 'wiki:last-2', taskRequirements: [{ task: 'a', status: ['active'] }] })
  })
  it('give way to the source, and keep the id the progress is saved under', () => {
    const own = { tasks: { real: source('real', [], { normalizedName: 'first' }) }, questItems: {} }
    const { tasks } = withCorrections(own, items, { ...NO_CORRECTIONS, added: chain() })
    expect(Object.keys(tasks)).toEqual(['real', 'wiki:last', 'wiki:last-2'])
    expect(tasks.real.siteId).toBe('wiki:first')
    expect(tasks['wiki:last'].taskRequirements).toEqual([{ task: 'real', status: ['complete'] }])
    expect(tasks['wiki:last-2'].taskRequirements).toEqual([]) // "A" is not in this source.
  })
  it('ignore items the source does not know', () => {
    const { tasks } = withCorrections({ tasks: {}, questItems: {} }, { items: {} }, { ...NO_CORRECTIONS, added: chain() })
    expect(tasks['wiki:first'].objectives[0].items).toBeUndefined()
    expect(tasks['wiki:first'].finishRewards.items).toEqual([])
  })
  it('are all in the site data', () => {
    const c = JSON.parse(readFileSync('scripts/corrections.json', 'utf8'))
    for (const lang of ['fr', 'en']) {
      const { quests } = load(lang)
      const slugs = new Set(quests.map((q) => q.slug))
      expect(c.added.filter((t: any) => !slugs.has(t.normalizedName))).toEqual([])
      expect(quests.filter((q) => c.retired.includes(q.id))).toEqual([])
    }
  })
})

describe('stock', () => {
  const need = { total: 10, foundInRaid: 4 }
  it('never lets a bought item stand for one found in raid', () => {
    expect(missingOf(need)).toBe(10)
    expect(missingOf(need, { raid: 0, other: 50 })).toBe(4)
    expect(missingOf(need, { raid: 4, other: 5 })).toBe(1)
  })
  it('uses spare items found in raid for the rest', () => {
    expect(missingOf(need, { raid: 7, other: 0 })).toBe(3)
    expect(missingOf(need, { raid: 50, other: 0 })).toBe(0)
  })
  it('forgets an item back to zero', () => {
    const stock = withHeld({}, 'x', { raid: 2 })
    expect(stock).toEqual({ x: { raid: 2, other: 0 } })
    expect(withHeld(stock, 'x', { raid: 0 })).toEqual({})
  })
  it('cleans damaged quantities', () => {
    expect(sanitize({ stock: { a: { raid: -1, other: 2.7 }, b: 5, c: { raid: 'x' }, d: { other: 1e12 } } }).stock)
      .toEqual({ a: { raid: 0, other: 2 }, d: { raid: 0, other: 99_999_999 } })
  })
})

describe('backup', () => {
  const saved: Saved = {
    progress: { a: 'done', b: 'active' },
    faction: 'USEC',
    profile: { level: 23, loyalty: { prapor: 3 }, reputation: { fence: -1.5 } },
    availableOnly: true,
    hideout: { vents: 2 },
    stock: { x: { raid: 1, other: 4 } },
    story: { s1: true },
  }
  const now = new Date('2026-12-24T12:00:00Z')

  it('restores what was exported', () => {
    expect(fromFile(toFile(saved, now), new Set(['a', 'b']))).toEqual({
      saved: { progress: saved.progress, faction: 'USEC', profile: saved.profile, hideout: { vents: 2 }, stock: saved.stock, story: { s1: true } }, exportedAt: now, unknown: 0,
    })
  })
  it('accepts a file made before the hideout, the stock and the story, without wiping them', () => {
    const { hideout: _, stock: __, story: ___, ...old } = JSON.parse(toFile(saved, now))
    const read = fromFile(JSON.stringify(old), new Set(['a', 'b']))
    expect(read).toMatchObject({ saved: { faction: 'USEC' } })
    expect(typeof read === 'object' && ('hideout' in read.saved || 'stock' in read.saved || 'story' in read.saved)).toBe(false)
  })
  it('skips and counts quests that no longer exist', () => {
    expect(fromFile(toFile(saved, now), new Set(['a']))).toMatchObject({ saved: { progress: { a: 'done' } }, unknown: 1 })
  })
  it('refuses anything else', () => {
    const none = new Set<string>()
    for (const text of ['', '{oops']) expect(fromFile(text, none)).toBe('unreadable')
    for (const text of ['null', '[]', '42', '{"progress":{}}']) expect(fromFile(text, none)).toBe('foreign')
    expect(fromFile(toFile(saved, now).replace('"version": 1', '"version": 2'), none)).toBe('newer')
  })
  it('cleans damaged values', () => {
    expect(sanitize({ progress: { a: 'done', b: 'hacked', c: 1 }, faction: 'X', profile: { level: 999, loyalty: { p: '4', q: 2 } } }))
      .toEqual({
        progress: { a: 'done' }, faction: 'all', profile: { level: 1, loyalty: { q: 2 }, reputation: {} }, availableOnly: false, hideout: {}, stock: {}, story: {},
      })
  })
})

describe('raid plan', () => {
  const item = (id: string, slot: Slot, power: number, price: number, more: Partial<GearItem> = {}): GearItem =>
    ({ id, base: id, name: id, short: id, icon: '', slot, power, size: [1, 1], offers: [{ trader: 'prapor', level: 1, price }], ...more })
  const gear: GearData = {
    items: [
      item('ak', 'primary', 0, 500, { caliber: 'c1', allround: true }),
      item('elite', 'primary', 0, 900, { caliber: 'c2', allround: true, offers: [{ trader: 'prapor', level: 4, price: 900 }] }),
      item('c1-good', 'ammo', 40, 10, { caliber: 'c1' }), item('c1-cheap', 'ammo', 22, 1, { caliber: 'c1' }),
      item('c2-ammo', 'ammo', 60, 10, { caliber: 'c2' }),
      item('vest3', 'body', 3, 100), item('vest5', 'body', 5, 900), item('helmet', 'head', 3, 50),
    ],
    slots: { ak: 'primary', bolt: 'primary', shotgun: 'primary', lmg: 'primary', vest3: 'body', vest5: 'body', helmet: 'head', mask: 'face' },
    calibers: { ak: 'c1' },
    fits: { ak: ['silencer'] },
  }
  const shoot = (slug: string, o: Partial<Objective>) => quest(slug, { objectives: [objective({ type: 'shoot', ...o })] })
  const plan = (quests: Quest[], loyalty = {}, budget: 'best' | 'cheap' = 'best') => planRaid(
    quests.map((q) => ({ quest: q, objectives: q.objectives })), gear,
    situation({ level: 1, loyalty, reputation: {} }, {}, 'all', buildGraph(quests)), budget)
  const ids = (p: { gear: Array<{ id: string }> }) => p.gear.map((g) => g.id)

  it('proposes the best kit sold at the trader level, or a cheap one', () => {
    expect(plan([]).weapons.map((w) => [w.id, w.ammo?.item.id])).toEqual([['ak', 'c1-good']])
    expect(plan([], { prapor: 4 }).weapons[0]!.id).toBe('elite')
    expect(ids(plan([]))).toEqual(['vest5', 'helmet'])
    const cheap = plan([], {}, 'cheap')
    expect([cheap.weapons[0]!.ammo!.item.id, ...ids(cheap)]).toEqual(['c1-cheap', 'vest3', 'helmet'])
    expect(cheap.total).toBe(500 + 120 + 100 + 50)
  })
  it('takes the weapon that serves the most quests', () => {
    const p = plan([shoot('a', { weapons: ['bolt', 'ak'] }), shoot('b', { weapons: ['ak'] })])
    expect(p.weapons.map((w) => [w.id, w.uses.length])).toEqual([['ak', 2]])
  })
  it('only takes a weapon that can carry the required parts', () => {
    const p = plan([shoot('a', { weapons: ['bolt', 'ak'], mods: [['silencer']] })])
    expect(p.weapons.map((w) => [w.id, w.mods, w.others])).toEqual([['ak', [['silencer']], []]])
    expect(plan([shoot('b', { weapons: ['bolt'], mods: [['silencer']] })]).conflicts).toHaveLength(1)
  })
  it('reports a third main weapon as a conflict', () => {
    const p = plan([shoot('a', { weapons: ['bolt'] }), shoot('b', { weapons: ['shotgun'] }), shoot('c', { weapons: ['lmg'] })])
    expect(p.weapons).toHaveLength(2)
    expect(p.conflicts.map((c) => [c.quest.slug, c.kind])).toEqual([['c', 'weapon']])
  })
  it('suggests no armor when a quest forbids it, and reports the clash', () => {
    const bare = shoot('bare', { notWearing: ['vest3', 'vest5'] })
    expect(ids(plan([bare]))).toEqual(['helmet'])
    expect(plan([bare]).barred).toEqual(['body'])
    expect(plan([bare, shoot('armored', { wearing: [['vest3']] })]).conflicts.map((c) => c.kind)).toEqual(['gear'])
  })
  it('reads clothing on different places as all required', () => {
    const slotOf = (id: string) => gear.slots[id]!
    expect(wearOptions([['vest3'], ['helmet']], slotOf)).toEqual([['vest3', 'helmet']])
    expect(wearOptions([['vest3'], ['vest5']], slotOf)).toEqual([['vest3'], ['vest5']])
  })
  it('intersects hours across midnight', () => {
    expect(plan([shoot('a', { hours: [21, 6] }), shoot('b', { hours: [22, 7] })]).hours).toEqual([22, 6])
    expect(plan([shoot('a', { hours: [21, 6] }), shoot('b', { hours: [10, 12] })]).conflicts.map((c) => c.kind)).toEqual(['hours'])
  })

  it.each([1, 2, 3, 4])('builds a complete kit and compatible quests on every real map (LL%i)', (level) => {
    const data = load('fr')
    const stock: GearData = JSON.parse(readFileSync('public/data/gear.fr.json', 'utf8'))
    const loyalty = Object.fromEntries(data.traders.map((t) => [t.slug, level]))
    const s = situation({ level: level * 15, loyalty, reputation: {} }, {}, 'USEC', buildGraph(data.quests))
    for (const map of data.maps) {
      const entries = forFaction(data.quests, 'USEC').filter((q) => isAvailable(s, q))
        .map((q) => ({ quest: q, objectives: objectivesOn(q, map.slug) })).filter((e) => e.objectives.length)
      const chosen = suggestQuests(entries, map.slug, stock, s)
      const p = planRaid(entries.filter((e) => chosen.includes(e.quest)), stock, s, 'best')
      expect(p.conflicts).toEqual([])
      expect(p.weapons.length).toBeGreaterThan(0)
      expect(p.total).toBeGreaterThan(0)
      for (const g of p.gear) expect(g.buy || data.items[g.id]).toBeTruthy()
      // A free choice of helmet must not take the place of the headset. An imposed one may.
      const imposed = p.gear.filter((g) => g.uses.length).map((g) => g.id)
      for (const slot of ['head', 'headset'] as const) {
        if (p.barred.includes(slot) || p.gear.some((g) => g.slot === slot)) continue
        const blocker = stock.items.some((i) => imposed.includes(i.base) && stock.items.some((o) => o.slot === slot && clash(i, o)))
        expect(blocker, `${map.slug} ${slot}`).toBe(true)
      }
    }
  })
})

describe('gear roulette', () => {
  const frItems = load('fr').items
  const stock: GearData = JSON.parse(readFileSync('public/data/gear.fr.json', 'utf8'))
  const quests = load('fr').quests
  const byId = new Map(stock.items.map((i) => [i.id, i]))
  const graph = buildGraph(quests)
  const player = (level: number) => situation(
    { level: 79, loyalty: Object.fromEntries(load('fr').traders.map((t) => [t.slug, level])), reputation: {} }, {}, 'all', graph)
  /** Repeatable luck, so that a failure can be reproduced. */
  const luck = (seed: number) => () => {
    seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x6d2b79f5 | 0
    return ((seed ^ (seed >>> 14)) >>> 0) / 4294967296
  }
  const check = (kit: Loadout) => {
    const at = (r: keyof Loadout) => byId.get(kit[r] ?? '')
    expect(at('primaryAmmo')!.caliber).toBe(at('primary')!.caliber)
    expect(at('sidearmAmmo')!.caliber).toBe(at('sidearm')!.caliber)
    expect(at('primary')!.kind).not.toMatch(/launcher/)
    for (const r of ['primary', 'sidearm', 'back'] as const) {
      const weapon = at(r)
      if (weapon && !/shotgun|sniper|marksman/.test(weapon.kind!)) expect(weapon.magazine, weapon.name).toBeDefined()
    }
    if (kit.back) expect(at('backAmmo')!.caliber).toBe(at('back')!.caliber)
    expect(at('rig')).toBeDefined()
    expect(!!at('body')).toBe(at('rig')!.slot !== 'carrier')
    const worn = (['head', 'headset', 'face', 'eyes', 'body', 'rig'] as const).flatMap((r) => at(r) ?? [])
    for (const a of worn) for (const b of worn) if (a !== b) expect(clash(a, b)).toBe(false)
    for (const r of ['head', 'backpack', 'medkit', 'painkiller'] as const) expect(at(r)).toBeDefined()
  }

  it.each([1, 2, 3, 4])('always draws a complete and coherent kit (LL%i)', (level) => {
    const s = player(level)
    for (let i = 0; i < 200; i++) {
      const style = (['any', 'poor', 'solid', 'chad'] as Style[])[i % 4]!
      const kit = rollKit({ gear: stock, offer: (x) => bestOffer(s, x), style, kept: {}, random: luck(i + 1) })
      check(kit)
      expect(kit.headset).toBeDefined()
      for (const id of Object.values(kit)) expect(bestOffer(s, byId.get(id)!)).toBeDefined()
      const load = stow(kit, stock)
      expect([...load.rig, ...load.backpack].flat().length).toBeGreaterThan(2)
    }
  })
  it('also works with the whole stock', () => {
    for (let i = 1; i < 100; i++) check(rollKit({ gear: stock, offer: cheapest, style: 'any', kept: {}, random: luck(i) }))
  })
  it('keeps locked items and adapts the rest', () => {
    const s = player(4)
    const roll = (kept: Loadout, i: number) =>
      rollKit({ gear: stock, offer: (x) => bestOffer(s, x), style: 'any', kept, random: luck(i) })
    for (let i = 1; i < 150; i++) {
      const first = roll({}, i)
      const kept: Loadout = i % 2
        ? { rig: first.rig, headset: first.headset }
        : { primary: first.primary, primaryAmmo: first.primaryAmmo, eyes: first.eyes }
      const second = roll(kept, i + 1000)
      for (const [reel, id] of Object.entries(kept)) if (id) expect(second[reel as keyof Loadout]).toBe(id)
      check(second)
    }
  })
  it.each([1, 2, 3, 4])('follows the quests of a planned raid on every map (LL%i)', (level) => {
    const s = player(level)
    let imposed = 0
    for (const map of load('fr').maps) {
      const entries = forFaction(quests, 'USEC').filter((q) => isAvailable(s, q)).map((q) => (
        { quest: q, objectives: [...objectivesOn(q, map.slug), ...objectivesOn(q, 'toutes')] })).filter((e) => e.objectives.length)
      // The suggestion, then every single quest: rare rules such as "no armor" must be met too.
      const chosen = suggestQuests(entries, map.slug, stock, s)
      for (const group of [entries.filter((e) => chosen.includes(e.quest)), ...entries.map((e) => [e])]) {
        const plan = planRaid(group, stock, s, 'best')
        const kit = rollKit({
          gear: stock, offer: (x) => bestOffer(s, x), style: 'any', kept: {}, rules: rulesOf(plan), random: luck(level * 31 + map.name.length),
        })
        const bases = Object.values(kit).map((id) => byId.get(id)!.base)
        const parcels = parcelsOf(luggageOf(group, map), frItems)
        const bagged = rollKit({
          gear: stock, offer: (x) => bestOffer(s, x), style: 'any', kept: {}, rules: rulesOf(plan, parcels), random: luck(level),
        })
        const load = stow(bagged, stock, parcels)
        const placed = [...load.rig, ...load.backpack].flat().filter((p) => p.item.quest)
        expect(placed.length + load.left.length).toBe(parcels.length)
        const holds = stock.items.some((i) => i.slot === 'backpack' && bestOffer(s, i) && !pack(i.grids!, parcels).left.length)
        if (holds) expect(load.left, `${map.slug} ${group[0]?.quest.slug}`).toEqual([])
        for (const id of plan.forbidden) expect(bases).not.toContain(id)
        if (plan.barred.includes('body')) expect(kit.body ?? (byId.get(kit.rig!)!.slot === 'carrier' ? kit.rig : undefined)).toBeUndefined()
        if (plan.barred.includes('head')) expect(kit.head).toBeUndefined()
        for (const r of requirementsOf(plan)) {
          if (r.slot === 'melee' || r.slot === 'launcher') continue
          const sold = stock.items.some((i) => r.ids.includes(i.base) && bestOffer(s, i)
            && (!i.caliber || stock.items.some((a) => a.slot === 'ammo' && a.caliber === i.caliber && bestOffer(s, a)))
            && (i.slot !== 'primary' || !/launcher/.test(i.kind!)) && (i.magazine || !/rifle|carbine|smg|s-a-w|l-m-g/.test(i.kind ?? '') || /sniper|marksman/.test(i.kind!)))
          if (sold) {
            imposed += 1
            expect(r.ids.some((id) => bases.includes(id)), `${map.slug} ${r.uses[0]!.quest.slug}`).toBe(true)
          }
        }
      }
    }
    if (level > 1) expect(imposed).toBeGreaterThan(5)
  })
  it('survives a trip through the link', () => {
    const s = player(4)
    const kit = rollKit({ gear: stock, offer: (x) => bestOffer(s, x), style: 'any', kept: {}, random: luck(7) })
    expect(decodeKit(encodeKit(kit), stock)).toEqual(kit)
    expect(seedOf(decodeKit(encodeKit(kit), stock)!)).toBe(seedOf(kit))
    for (const bad of ['', 'x', '.'.repeat(18), encodeKit({ ...kit, primary: kit.head })]) expect(decodeKit(bad, stock)).toBeNull()
  })
})

describe('compartments', () => {
  it('uses surveyed positions, and stacks an unknown item sensibly', () => {
    const sizes: Size[] = [[2, 2], [4, 4], [2, 2]]
    expect(arrange(sizes, [[2, 2, 0, 0], [2, 2, 2, 0], [4, 4, 0, 2]], 0).layout).toEqual([[0, 0], [2, 0], [0, 2]])
    // Positions of an item that changed since the survey are not trusted.
    expect(arrange(sizes, [[9, 9, 0, 0]], 0)).toEqual({ grids: [[4, 4], [2, 2], [2, 2]], layout: [[0, 0], [0, 4], [2, 4]] })
  })
  it('never overlaps on real items', () => {
    const stock: GearData = JSON.parse(readFileSync('public/data/gear.fr.json', 'utf8'))
    for (const item of stock.items) {
      const boxes = (item.grids ?? []).map(([w, h], i) => ({ w, h, x: item.layout![i]![0], y: item.layout![i]![1] }))
      for (const a of boxes) {
        for (const b of boxes) {
          if (a !== b) expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, item.name).toBe(false)
        }
      }
    }
  })
})

it('packs items without overlap, turning them when needed', () => {
  const sizes: Size[] = [[1, 2], [1, 2], [2, 2], [1, 1], [3, 1]]
  const { grids, left } = pack([[2, 2], [2, 1], [3, 2]], sizes.map((size, i) => ({ size, i })))
  expect(left.map((l) => l.i)).toEqual([4])
  expect(grids[1]).toMatchObject([{ item: { i: 0 }, size: [2, 1] }])
  grids.forEach((placed, g) => {
    const cells = placed.flatMap(({ x, y, size: [w, h] }) =>
      Array.from({ length: w * h }, (_, n) => `${x + (n % w)},${y + Math.floor(n / w)}`))
    expect(new Set(cells).size, `grid ${g}`).toBe(cells.length)
  })
})

it('packs what quests need once per piece, choosing the smallest alternative', () => {
  const item = (size: Size) => ({ name: 'n', short: 's', icon: '', size })
  const items = { marker: item([1, 1]), rifle: item([6, 2]), pistol: item([2, 1]), key: item([1, 1]), pass: item([1, 1]) }
  const q = quest('q', { objectives: [
    objective({ type: 'mark', items: ['marker'], count: 3, maps: ['m'] }),
    objective({ type: 'plantItem', items: ['rifle', 'pistol'], maps: ['m'], keys: [['key']] }),
    objective({ type: 'plantItem', items: ['pistol'], maps: ['m'] }),
    objective({ type: 'plantItem', items: ['rifle'], maps: ['elsewhere'] }),
  ] })
  const map = { slug: 'm', name: 'm', duration: 0, bosses: [], accessKeys: ['pass'], exits: [], bossZones: [] }
  const parcels = parcelsOf(luggageOf([{ quest: q, objectives: objectivesOn(q, 'm') }], map), items)
  expect(parcels.map((p) => p.key.replace(/\d*-/, '-').replace(/-\d+$/, ''))).toEqual(
    ['bring-pistol', 'bring-pistol', 'bring-marker', 'bring-marker', 'bring-marker', 'access-pass', 'key-key'])
  expect(new Set(parcels.map((p) => p.key)).size).toBe(parcels.length)
})

describe('weapon workbench', () => {
  const arsenal: Arsenal = JSON.parse(readFileSync('public/data/arsenal.json', 'utf8'))
  const m4 = arsenal.weapons.find((w) => w.id === '5447a9cd4bdc2dbd208b4567')!

  it('agrees with tarkov.dev on every complete weapon', () => {
    let checked = 0
    for (const weapon of arsenal.weapons) {
      for (const { id, tree, reference: [ergonomics, vertical, horizontal, moa] } of weapon.presets) {
        // It counts a part mounted twice only once: those models cannot be compared.
        const parts = mounted(tree).map((m) => m.part)
        if (new Set(parts).size !== parts.length) continue
        const s = statsOf(arsenal, weapon, tree)
        // Accuracy modifiers are left out of this figure.
        const modifiers = mounted(tree).reduce((sum, m) => sum + (arsenal.parts[m.part]!.accuracy ?? 0), 0)
        expect(Math.abs(s.ergonomics - Math.min(100, Math.max(0, ergonomics))), id).toBeLessThan(0.01)
        expect(Math.abs(s.recoilVertical - vertical), id).toBeLessThan(0.51)
        expect(Math.abs(s.recoilHorizontal - horizontal), id).toBeLessThan(0.51)
        if (moa !== null) expect(Math.abs(s.spread / (1 - modifiers) - moa), id).toBeLessThan(0.02)
        checked += 1
      }
    }
    expect(checked).toBeGreaterThan(300)
  })
  it('starts from models that are complete and free of conflicts', () => {
    const wrong = arsenal.weapons.flatMap((w) => w.presets.filter((p) => missing(arsenal, w, p.tree).length
      || mounted(p.tree).some((m) => blockers(arsenal, w, p.tree, m.path, m.part).length)).map((p) => p.id))
    // The source itself has a few odd models.
    expect(wrong.length).toBeLessThan(12)
  })
  it('keeps every build through its link, and drops what does not fit', () => {
    for (const weapon of arsenal.weapons) {
      for (const { tree } of weapon.presets) {
        const code = encodeBuild(arsenal, weapon, tree)
        const back = decodeBuild(arsenal, code)!
        expect(encodeBuild(arsenal, arsenal.weapons[back.weapon]!, back.tree)).toBe(code)
      }
    }
    expect(decodeBuild(arsenal, 'nonsense')).toBeNull()
    expect(mounted(decodeBuild(arsenal, `${m4.id}00${'x'.repeat(24)}zz`)!.tree)).toEqual([])
  })
  it('replaces a part, carries over what still fits, and never edits the original', () => {
    const { tree } = m4.presets[0]!
    const before = JSON.stringify(tree)
    const stock = m4.slots!.findIndex((s) => s.name === 'MOD_RECIEVER')
    const others = arsenal.lists[m4.slots![stock]!.list]!.filter((p) => p !== partAt(tree, [stock]))
    const swapped = mount(arsenal, tree, [stock], others[0]!)
    expect(partAt(swapped, [stock])).toBe(others[0])
    expect(mounted(swapped).length).toBeGreaterThan(1)
    for (const { path, part } of mounted(swapped)) {
      const owner = path.length > 1 ? arsenal.parts[partAt(swapped, path.slice(0, -1))!]! : m4
      expect(arsenal.lists[owner.slots![path.at(-1)!]!.list]).toContain(part)
    }
    expect(missing(arsenal, m4, mount(arsenal, tree, [stock], null))).toContain('MOD_RECIEVER')
    expect(JSON.stringify(tree)).toBe(before)
    expect(closestPreset(m4, tree)).toEqual({ id: m4.presets[0]!.id, exact: true })
    expect(closestPreset(m4, swapped)!.exact).toBe(false)
  })
  it('has one name per part in each language', () => {
    for (const lang of ['fr', 'en']) {
      const names: ArsenalNames = JSON.parse(readFileSync(`public/data/arsenal.${lang}.json`, 'utf8'))
      expect([names.parts.length, names.weapons.length, names.ammo.length]).toEqual([arsenal.parts.length, arsenal.weapons.length, arsenal.ammo.length])
      for (const w of arsenal.weapons) for (const p of w.presets) expect(names.presets[p.id]).toBeTruthy()
    }
  })
})

describe('ballistics', () => {
  it('slows every round down without ever stopping the power loss at more than half', () => {
    const arsenal: Arsenal = JSON.parse(readFileSync('public/data/arsenal.json', 'utf8'))
    const distances = [0, 50, 100, 300, 600, 1000]
    for (const a of arsenal.ammo) {
      const speeds = speedsAt(a.speed, a.coefficient, distances)
      expect(speeds[0]).toBeCloseTo(a.speed, 5)
      speeds.forEach((v, i) => {
        expect(v).toBeGreaterThanOrEqual(0)
        if (i) expect(v).toBeLessThanOrEqual(speeds[i - 1]!)
        expect(powerLeft(v, a.speed)).toBeGreaterThanOrEqual(0.5)
      })
    }
  })
  it('finds the published falloff of 5.45 PP gs', () => {
    // Muzzle 886 m/s, coefficient 0.254, penetration 36 when the table was made: 34.75 at 50 m, 33.56 at 100 m.
    const [near, far] = speedsAt(886, 0.254, [50, 100]).map((v) => 36 * powerLeft(v, 886))
    expect(Math.abs(near! - 34.75)).toBeLessThan(0.05)
    expect(Math.abs(far! - 33.56)).toBeLessThan(0.05)
  })
  it('gives sensible chances against armor', () => {
    expect(penetrationChance(60, 1)).toBeGreaterThan(0.95)
    expect(penetrationChance(10, 6)).toBe(0)
    expect(penetrationChance(40, 4)).toBeGreaterThan(0.7)
    for (let p = 1; p < 80; p++) expect(penetrationChance(p + 1, 4)).toBeGreaterThanOrEqual(penetrationChance(p, 4) - 1e-9)
    expect(penetrationChance(40, 5, 40)).toBeGreaterThan(penetrationChance(40, 5, 100))
  })
})
