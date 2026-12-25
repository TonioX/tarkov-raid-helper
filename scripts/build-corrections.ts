/* Compares every source we know of and writes our own file of corrections.
   - tarkov.dev: the base, read from the game, but it lacks some quests.
   - the wiki: complete and current, but written by hand.
   - TarkovTracker: game ids and places for part of what tarkov.dev lacks.
   Run it before build-data.ts, which applies the file. */
import { readFile, writeFile } from 'node:fs/promises'
import { API, CORRECTIONS_FILE, GAME_MODE, LOYALTY_FILE, MAX_ADDED, TRACKER_URLS } from './config.ts'
import { compare, NO_CORRECTIONS, outdatedTwins, questsFromWiki, type Corrections, type Index } from './corrections.ts'
import { field, getJson, isHistorical, linksOf, listedTitles, pageTitle, section, wikiPages } from './wiki.ts'

type Raw = any

const base = `${API}/${GAME_MODE}`
const data = (file: string) => getJson(`${base}/${file}`).then((r) => r.data)
const tracker = async (): Promise<Raw[] | null> => {
  for (const url of TRACKER_URLS) {
    const found = await getJson(url).catch(() => null)
    if (found?.tasksAdd) return Object.values({ ...found.tasksAdd, ...found.modes?.[GAME_MODE]?.tasksAdd })
  }
  return null
}

const [source, traders, maps, items, en, enTraders, enMaps, enItems, listed, fromTracker, loyalty, before] = await Promise.all([
  data('tasks'), data('traders'), data('maps'), data('items'),
  data('tasks_en'), data('traders_en'), data('maps_en'), data('items_en'),
  listedTitles(), tracker(),
  readFile(LOYALTY_FILE, 'utf8').then(JSON.parse),
  readFile(CORRECTIONS_FILE, 'utf8').then(JSON.parse, () => NO_CORRECTIONS) as Promise<Corrections>,
])

const removed = new Set<string>(loyalty.retired)
const tasks: Raw[] = Object.values<Raw>(source.tasks).filter((t) => !removed.has(t.id))
const everTitles = new Set(Object.values<Raw>(source.tasks).map(pageTitle))
const pages = await wikiPages([...everTitles].filter((t) => t !== null).concat([...listed]))
const pageOf = (task: Raw) => pages.get(pageTitle(task) ?? '')?.text ?? ''

/** The wiki adds "(quest)" when something else has the same name. */
const bare = (title: string) => title.replace(/ \(quest\)$/, '')
// A source page may be known by an older title than the list's.
const known = new Map<string, string>()
for (const t of Object.values<Raw>(source.tasks)) {
  for (const title of [en[t.name], pageTitle(t), pages.get(pageTitle(t) ?? '')?.title]) if (title) known.set(bare(title), t.id)
}

const traderNames = new Set(Object.values<Raw>(traders).map((t) => enTraders[t.name] ?? t.name))
const isMissing = (title: string): boolean => {
  const page = pages.get(title)!
  // Story chapters use the same box, without a trader.
  return /\{\{\s*Infobox quest/i.test(page.text) && linksOf(field(page.text, 'given by')).some((t) => traderNames.has(t))
    && !known.has(bare(title)) && !known.has(bare(page.title))
    && !isHistorical(page.text) && !/\{\{\s*Event content/i.test(page.text)
    && !/^\[\[Arena\]\]$/.test(field(page.text, 'location'))
    && !/not available in the PvE/i.test(page.text)
}
const missing = [...listed].filter(isMissing).map((title) => ({ title: pages.get(title)!.title, page: pages.get(title)!.text }))
if (missing.length > MAX_ADDED) throw new Error(`${missing.length} quêtes manquantes selon le wiki : trop pour être vrai, fichier non modifié.`)

type Found = { ids: string[]; quest: boolean }
const [byItemName, byItemPage] = [new Map<string, Found>(), new Map<string, Found>()]
const register = (into: Map<string, Found>, key: string | null | undefined, id: string, quest: boolean) => {
  if (!key) return
  const found = into.get(key)
  if (!found) into.set(key, { ids: [id], quest })
  else if (found.quest === quest) found.ids.push(id)
}
for (const [list, names, quest] of [[items.items, enItems, false], [source.questItems, en, true]] as const) {
  for (const i of Object.values<Raw>(list)) {
    if (i.types?.includes('preset')) continue
    register(byItemName, names[i.name], i.id, quest)
    register(byItemPage, pageTitle(i), i.id, quest)
  }
}
// The source's order changes from one download to the next.
for (const found of [...byItemName.values(), ...byItemPage.values()]) found.ids.sort()
const itemOf = (title: string) => byItemName.get(title) ?? byItemPage.get(title)
// The wiki links some items by an older name.
const links = missing.flatMap(({ page }) => [...section(page, 'Objectives'), ...section(page, 'Rewards')].flatMap(linksOf))
const renamed = await wikiPages(links.filter((l) => !itemOf(l)))

const index: Index = {
  maps: new Map(Object.values<Raw>(maps.maps).map((m) => [enMaps[m.name] ?? m.name, m.id])),
  traders: new Map(Object.values<Raw>(traders).map((t) => [enTraders[t.name] ?? t.name, t.id])),
  item: (title) => itemOf(title) ?? itemOf(renamed.get(title)?.title ?? ''),
}

// Without TarkovTracker, what it gave last time still holds.
const lastKnown = before.added.map((t) => ({
  ...t, taskRequirements: t.taskRequirements.map((r: Raw) => ({ ...r, task: { id: r.task, name: before.added.find((a) => a.id === r.task)?.name } })),
}))
const added = questsFromWiki(missing, known, fromTracker ?? lastKnown, index,
  new Map(before.added.map((t) => [t.normalizedName, t.id])))

const changed: Corrections['changed'] = {}
const review: Corrections['review'] = []
const retired: string[] = []
const byName = new Map<string, Raw[]>()
for (const t of tasks) byName.set(`${en[t.name]} ${t.trader}`, [...byName.get(`${en[t.name]} ${t.trader}`) ?? [], t])
for (const twins of byName.values()) {
  retired.push(...outdatedTwins(twins, pageOf(twins[0]), en, index))
}
const addedIds = new Map(added.map((t) => [t.name as string, t.id as string]))
for (const t of tasks) {
  if (retired.includes(t.id) || !pageOf(t)) continue
  const { change, review: doubts } = compare(t, pageOf(t), en, index)
  const requires = linksOf(field(pageOf(t), 'previous')).filter((title) => addedIds.has(title))
    .map((title) => ({ task: addedIds.get(title)!, status: ['complete'] }))
  if (requires.length) change.requires = requires
  if (Object.keys(change).length) changed[t.id] = change
  review.push(...doubts)
}

// A quest we added is now in the source: its progress stays under the first id.
const ids: Corrections['ids'] = { ...before.ids }
for (const old of before.added) {
  const now = known.get(bare(old.name))
  if (now && now !== old.id && !source.tasks[old.id]) ids[now] ??= old.id
}

const sorted = <T,>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)))
const result: Corrections = {
  added: added.sort((a, b) => a.normalizedName.localeCompare(b.normalizedName)),
  changed: sorted(changed),
  retired: retired.sort(),
  ids: sorted(ids),
  review: review.sort((a, b) => a.quest.localeCompare(b.quest)),
}
await writeFile(CORRECTIONS_FILE, `${JSON.stringify(result, null, 2)}\n`)
if (!fromTracker) console.warn('TarkovTracker indisponible : identifiants et zones de la dernière fois gardés.')
for (const r of review) console.warn(`À vérifier en jeu : ${r.quest}\n  source : ${r.source}\n  wiki   : ${r.wiki}`)
console.log(`${CORRECTIONS_FILE} : ${added.length} quêtes ajoutées, ${Object.keys(changed).length} corrigées, `
  + `${retired.length} périmées, ${review.length} désaccords à vérifier`)
