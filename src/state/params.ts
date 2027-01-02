import { useCallback } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { CHAPTER } from '../domain/story.ts'
import type { Objective } from '../domain/types.ts'

type Changes = Record<string, string | null | undefined>

/** Query-string state: filters and the open quest survive reloads and sharing. */
export function useParam() {
  const [params, setParams] = useSearchParams()
  const set = useCallback((changes: Changes, replace = true) => {
    // Read from the address bar, not from the last render: two quick changes must both count.
    const next = new URLSearchParams(window.location.search)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { replace, preventScrollReset: true })
  }, [setParams])
  return { get: (key: string) => params.get(key) ?? '', set }
}

/** Same limit as in app.css: below it the quest sheet covers the whole screen. */
const NARROW = '(max-width: 1000px)'

/** Link target that shows an objective on its map, next to the sheet when it fits. */
export function useMapHref() {
  const { pathname, search } = useLocation()
  return (quest: string | null, objective: Objective, map = objective.spots?.[0]?.map) => {
    const to = `/cartes/${map}`
    const params = new URLSearchParams(pathname === to ? search : '')
    params.set('objectif', objective.id)
    if (!quest || matchMedia(NARROW).matches) params.delete('quete')
    else params.set('quete', quest)
    return { to: { pathname: to, search: params.toString() }, state: { focus: true } }
  }
}

/** Link target that opens a quest over the current view. A story chapter has its own page. */
export function useQuestHref() {
  const { pathname, search } = useLocation()
  return (slug: string | null) => {
    if (slug?.startsWith(CHAPTER)) return { pathname: `/histoire/${slug.slice(CHAPTER.length)}`, search: '' }
    const params = new URLSearchParams(search)
    if (slug) params.set('quete', slug)
    else params.delete('quete')
    params.delete('objectif')
    return { pathname, search: params.toString() }
  }
}
