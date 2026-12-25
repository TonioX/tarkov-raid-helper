/* The source gives some quest conditions as an opaque variable. Each variable
   counts the quests completed at one loyalty level (LL) of one trader. The wiki
   gives both numbers per quest, which is enough to name every variable.
   It also gives the level of quests for which the source says nothing: without
   it they would be missing from those counts.
   Last, the source keeps quests that were removed from the game: the wiki tells
   which ones. */
import { readFile, writeFile } from 'node:fs/promises'
import { API, GAME_MODE, LOYALTY_FILE, MAX_RETIRED } from './config.ts'

const WIKI = 'https://escapefromtarkov.fandom.com/api.php'

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) })
  if (!res.ok) throw new Error(`${url.slice(0, 120)} : HTTP ${res.status}`)
  return res.json()
}

const [{ data: { tasks } }, { data: traders }] = await Promise.all([
  getJson(`${API}/${GAME_MODE}/tasks`), getJson(`${API}/${GAME_MODE}/traders`),
])

const wanted = Object.values<any>(tasks).flatMap((task) =>
  (task.otherRequirements ?? [])
    .filter((r: any) => r.type === 'globalVariable' && task.wikiLink)
    .map((r: any) => ({
      variable: r.variableId as string,
      count: r.value as number,
      trader: traders[task.trader].normalizedName as string,
      title: pageTitle(task)!,
    })))

function pageTitle(task: any): string | null {
  return task.wikiLink ? decodeURIComponent(task.wikiLink.split('/wiki/')[1]).replace(/_/g, ' ') : null
}

const pages = new Map<string, string>()
/** Page title after redirects. */
const finalTitle = new Map<string, string>()
const titles = [...new Set(Object.values<any>(tasks).map(pageTitle).filter((x) => x !== null))]
const batches = Array.from({ length: Math.ceil(titles.length / 50) }, (_, i) => titles.slice(i * 50, i * 50 + 50))
await Promise.all(batches.map(async (batch) => {
  const { query } = await getJson(`${WIKI}?action=query&prop=revisions&rvprop=content&rvslots=main&redirects=1`
    + `&format=json&formatversion=2&titles=${encodeURIComponent(batch.join('|'))}`)
  const moved = new Map<string, string>([...(query.normalized ?? []), ...(query.redirects ?? [])].map((m: any) => [m.from, m.to]))
  const content = new Map<string, string>(query.pages.map((p: any) => [p.title, p.revisions?.[0].slots.main.content ?? '']))
  for (const title of batch) {
    let name = title
    for (let hops = 0; hops < 5 && moved.has(name); hops++) name = moved.get(name)!
    pages.set(title, content.get(name) ?? '')
    finalTitle.set(title, name)
  }
}))

const field = (text: string, name: string) =>
  Number(text.match(new RegExp(`\\|\\s*${name}[ \\t]*=[ \\t]*(\\d+)`))?.[1] ?? NaN)

const found = new Map<string, Set<string>>()
for (const { variable, count, trader, title } of wanted) {
  const set = found.get(variable) ?? new Set()
  found.set(variable, set)
  const level = field(pages.get(title)!, 'LL requirement')
  // Trust a page only when its quest count matches the source.
  if (level && field(pages.get(title)!, 'LL quests') === count) set.add(`${trader}:${level}`)
}

interface Loyalty {
  variables: Record<string, { trader: string; level: number }>
  quests: Record<string, number>
  retired: string[]
}
// What an emptied or missing wiki page no longer says is still known from last time.
const before: Loyalty = await readFile(LOYALTY_FILE, 'utf8').then(JSON.parse, () => ({ variables: {}, quests: {}, retired: [] }))

const variables: Loyalty['variables'] = {}
for (const [variable, matches] of [...found].sort(([a], [b]) => a.localeCompare(b))) {
  const known = before.variables[variable]
  if (matches.size !== 1 && known) {
    variables[variable] = known
    continue
  }
  if (matches.size !== 1) {
    console.warn(`${variable} : ${matches.size ? `ambigu (${[...matches].join(', ')})` : 'absent du wiki'}, laissée inexpliquée`)
    continue
  }
  const [trader, level] = [...matches][0]!.split(':')
  variables[variable] = { trader: trader!, level: Number(level) }
}

const quests: Loyalty['quests'] = {}
for (const task of Object.values<any>(tasks)) {
  const title = pageTitle(task)
  const inSource = task.traderRequirements.some((r: any) => r.requirementType === 'level' && r.trader === task.trader)
    || (task.otherRequirements ?? []).some((r: any) => variables[r.variableId])
  if (inSource) continue
  const level = (title && field(pages.get(title)!, 'LL requirement')) || before.quests[task.id]
  if (level) quests[task.id] = level
}

/* Removed from the game: marked as such on its own page, and gone from the list
   of current quests. Both are needed, so one bad edit cannot hide a quest. */
const { parse } = await getJson(`${WIKI}?action=parse&page=Quests&prop=wikitext&format=json&formatversion=2`)
const listed = new Set([...(parse.wikitext as string).matchAll(/\[\[([^\]|#]+)/g)].map((m) => m[1]!.trim().replace(/_/g, ' ')))
const retired = Object.values<any>(tasks).filter((task) => {
  const title = pageTitle(task)
  const text = title && pages.get(title)
  if (!text) return before.retired?.includes(task.id)
  return /\{\{\s*Historical content/i.test(text) && !listed.has(title) && !listed.has(finalTitle.get(title)!)
}).map((task) => task.id as string).sort()
if (retired.length > MAX_RETIRED) throw new Error(`${retired.length} quêtes retirées selon le wiki : trop pour être vrai, fichier non modifié.`)

if (found.size && !Object.keys(variables).length) throw new Error('Aucune variable identifiée, fichier non modifié.')
await writeFile(LOYALTY_FILE, `${JSON.stringify({ variables, quests, retired }, null, 2)}\n`)
console.log(`${LOYALTY_FILE} : ${Object.keys(variables).length} variables identifiées sur ${found.size}, `
  + `niveau de marchand ajouté à ${Object.keys(quests).length} quêtes, ${retired.length} quêtes retirées du jeu`)
