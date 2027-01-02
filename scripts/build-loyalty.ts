/* The source gives some quest conditions as an opaque variable. Each variable
   counts the quests completed at one loyalty level (LL) of one trader. The wiki
   gives both numbers per quest, which is enough to name every variable.
   It also gives the level of quests for which the source says nothing: without
   it they would be missing from those counts.
   Last, the source keeps quests that were removed from the game: the wiki tells
   which ones. */
import { readFile, writeFile } from 'node:fs/promises'
import { API, GAME_MODE, LOYALTY_FILE, MAX_RETIRED, QUEST_COUNT_TYPES } from './config.ts'
import { field, getJson, isHistorical, listedTitles, pageTitle, wikiPages } from './wiki.ts'

const [{ data: { tasks } }, { data: traders }] = await Promise.all([
  getJson(`${API}/${GAME_MODE}/tasks`), getJson(`${API}/${GAME_MODE}/traders`),
])

const wanted = Object.values<any>(tasks).flatMap((task) =>
  (task.otherRequirements ?? [])
    .filter((r: any) => QUEST_COUNT_TYPES.has(r.type) && task.wikiLink)
    .map((r: any) => ({
      variable: r.variableId as string,
      count: r.value as number,
      trader: traders[task.trader].normalizedName as string,
      title: pageTitle(task)!,
    })))

const pages = await wikiPages(Object.values<any>(tasks).map(pageTitle).filter((x) => x !== null))
const number = (title: string, name: string) => Number(field(pages.get(title)!.text, name).match(/^\d+/)?.[0] ?? NaN)

const found = new Map<string, Set<string>>()
for (const { variable, count, trader, title } of wanted) {
  const set = found.get(variable) ?? new Set()
  found.set(variable, set)
  const level = number(title, 'LL requirement')
  // Trust a page only when its quest count matches the source.
  if (level && number(title, 'LL quests') === count) set.add(`${trader}:${level}`)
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
  const level = (title && number(title, 'LL requirement')) || before.quests[task.id]
  if (level) quests[task.id] = level
}

/* Removed from the game: marked as such on its own page, and gone from the list
   of current quests. Both are needed, so one bad edit cannot hide a quest. */
const listed = await listedTitles()
const retired = Object.values<any>(tasks).filter((task) => {
  const title = pageTitle(task)
  const page = title ? pages.get(title) : undefined
  if (!title || !page?.text) return before.retired?.includes(task.id)
  return isHistorical(page.text) && !listed.has(title) && !listed.has(page.title)
}).map((task) => task.id as string).sort()
if (retired.length > MAX_RETIRED) throw new Error(`${retired.length} quêtes retirées selon le wiki : trop pour être vrai, fichier non modifié.`)

if (found.size && !Object.keys(variables).length) throw new Error('Aucune variable identifiée, fichier non modifié.')
await writeFile(LOYALTY_FILE, `${JSON.stringify({ variables, quests, retired }, null, 2)}\n`)
console.log(`${LOYALTY_FILE} : ${Object.keys(variables).length} variables identifiées sur ${found.size}, `
  + `niveau de marchand ajouté à ${Object.keys(quests).length} quêtes, ${retired.length} quêtes retirées du jeu`)
