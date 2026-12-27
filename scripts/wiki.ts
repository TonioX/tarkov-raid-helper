/* Reading the wiki: downloads, and the few pieces of its markup that matter. */
const WIKI = 'https://escapefromtarkov.fandom.com/api.php'

export async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) })
  if (!res.ok) throw new Error(`${url.slice(0, 120)} : HTTP ${res.status}`)
  return res.json()
}

export interface Page { /** Title after redirects. */ title: string; text: string }

/** Pages of one answer by requested title. A missing page has an empty text. */
export function pagesOf(query: any, asked: string[]): Array<[string, Page]> {
  // Titles of another language's wiki ("zh:任務") are answered apart, without any page.
  if (!query?.pages && !query?.interwiki) throw new Error('Réponse du wiki sans pages.')
  const moved = new Map<string, string>([...(query.normalized ?? []), ...(query.redirects ?? [])].map((m: any) => [m.from, m.to]))
  const content = new Map<string, string>((query.pages ?? []).map((p: any) => [p.title, p.revisions?.[0].slots.main.content ?? '']))
  return asked.map((from) => {
    let title = from
    for (let hops = 0; hops < 5 && moved.has(title); hops++) title = moved.get(title)!
    return [from, { title, text: content.get(title) ?? '' }]
  })
}

/** Pages by requested title. A missing page has an empty text. */
export async function wikiPages(titles: string[]): Promise<Map<string, Page>> {
  const unique = [...new Set(titles)]
  const batches = Array.from({ length: Math.ceil(unique.length / 50) }, (_, i) => unique.slice(i * 50, i * 50 + 50))
  const pages = new Map<string, Page>()
  await Promise.all(batches.map(async (batch) => {
    const { query } = await getJson(`${WIKI}?action=query&prop=revisions&rvprop=content&rvslots=main&redirects=1`
      + `&format=json&formatversion=2&titles=${encodeURIComponent(batch.join('|'))}`)
    for (const [asked, page] of pagesOf(query, batch)) pages.set(asked, page)
  }))
  return pages
}

/** Titles linked from the page listing the current quests. */
export async function listedTitles(): Promise<Set<string>> {
  const { parse } = await getJson(`${WIKI}?action=parse&page=Quests&prop=wikitext&format=json&formatversion=2`)
  return new Set(linksOf(parse.wikitext))
}

export const linksOf = (text: string): string[] =>
  [...text.matchAll(/\[\[([^\]|#]+)/g)].map((m) => m[1]!.trim().replace(/_/g, ' '))

export const pageTitle = (raw: { wikiLink?: string | null }): string | null =>
  raw.wikiLink ? decodeURIComponent(raw.wikiLink.split('/wiki/')[1]!).replace(/_/g, ' ').trim() : null

/** Value of one line of the page's summary box. */
export const field = (text: string, name: string): string =>
  text.match(new RegExp(`^\\|[ \\t]*${name}[ \\t]*=(.*)$`, 'm'))?.[1]!.trim() ?? ''

/** Lines of a section, up to the next title. */
export const section = (text: string, name: string): string[] =>
  text.match(new RegExp(`^==[ \\t]*${name}[ \\t]*==[ \\t]*$([\\s\\S]*?)(?=^==[^=]|(?![\\s\\S]))`, 'm'))?.[1]!.split('\n') ?? []

export const isHistorical = (text: string) => /\{\{\s*Historical content/i.test(text)

/** What a reader sees of a line of markup. */
export const plain = (text: string): string => text
  .replace(/<[^>]+>/g, '')
  .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
  .replace(/'{2,}/g, '')
  .replace(/^[*\s]+/, '')
  .replace(/\s+/g, ' ')
  .trim()
