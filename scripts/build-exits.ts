/* Reads the conditions of the extracts on the wiki. Run it before build-data.ts. */
import { readFile, writeFile } from 'node:fs/promises'
import { API, EXITS_FILE, GAME_MODE, MAP_VARIANTS, MIN_EXITS } from './config.ts'
import { exitKey, exitsFromWiki, type WikiExits } from './exits.ts'
import { getJson, pageTitle, wikiPages } from './wiki.ts'

const data = (file: string) => getJson(`${API}/${GAME_MODE}/${file}`).then((r) => r.data)
const [{ maps }, en] = await Promise.all([data('maps'), data('maps_en')])
const wanted = Object.values<any>(maps).filter((m) => m.wiki && !MAP_VARIANTS[m.normalizedName])
const titleOf = (m: any) => pageTitle({ wikiLink: m.wiki })!
const pages = await wikiPages(wanted.map(titleOf))

const found: WikiExits = {}
for (const m of wanted.sort((a, b) => (a.normalizedName < b.normalizedName ? -1 : 1))) {
  const exits = exitsFromWiki(pages.get(titleOf(m))!.text)
  if (Object.keys(exits).length) found[m.normalizedName] = exits
}
const total = Object.values(found).reduce((sum, exits) => sum + Object.keys(exits).length, 0)
if (total < MIN_EXITS) throw new Error(`Seulement ${total} extractions lues sur le wiki, fichier non modifié.`)

for (const m of wanted) {
  const ours = new Set((m.extracts ?? []).map((e: any) => exitKey(en[e.name] ?? e.name)))
  const lost = Object.keys(found[m.normalizedName] ?? {}).filter((name) => !ours.has(name))
  if (lost.length) console.warn(`${m.normalizedName} : sans position dans la source : ${lost.join(', ')}`)
}
const json = `${JSON.stringify(found, null, 1)}\n`
const before = await readFile(EXITS_FILE, 'utf8').catch(() => '')
if (before.replace(/\r\n/g, '\n') !== json) await writeFile(EXITS_FILE, json)
console.log(`${EXITS_FILE} : ${total} extractions, ${Object.keys(found).length} cartes`)
