import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react'
import { buildGraph, type QuestGraph } from '../domain/graph.ts'
import { useI18n } from '../i18n/index.tsx'
import type { Dataset, GameMap, Trader } from '../domain/types.ts'

export interface Data extends Dataset {
  graph: QuestGraph
  traderBySlug: Map<string, Trader>
  mapBySlug: Map<string, GameMap>
}

const DataContext = createContext<Data | null>(null)

export function useData(): Data {
  const data = use(DataContext)
  if (!data) throw new Error('useData hors de DataProvider')
  return data
}

export function DataProvider({ children }: { children: ReactNode }) {
  const { lang, t } = useI18n()
  const [dataset, setDataset] = useState<Dataset | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const abort = new AbortController()
    setFailed(false)
    fetch(`${import.meta.env.BASE_URL}data/quests.${lang}.json`, { signal: abort.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<Dataset>
      })
      .then(setDataset)
      .catch(() => { if (!abort.signal.aborted) setFailed(true) })
    return () => abort.abort()
  }, [attempt, lang])

  const data = useMemo<Data | null>(() => dataset && {
    ...dataset,
    hideout: dataset.hideout ?? [], // A cached file may predate the hideout,
    story: dataset.story ?? [], // or the story.
    graph: buildGraph(dataset.quests),
    traderBySlug: new Map(dataset.traders.map((t) => [t.slug, t])),
    mapBySlug: new Map(dataset.maps.map((m) => [m.slug, m])),
  }, [dataset])

  if (failed) {
    return (
      <div className="notice" role="alert">
        <h1>{t.loadFailed}</h1>
        <p>{t.loadFailedHelp}</p>
        <button className="button" onClick={() => setAttempt((n) => n + 1)}>{t.retry}</button>
      </div>
    )
  }
  if (!data) return <div className="notice" role="status">{t.loadingQuests}</div>
  return <DataContext value={data}>{children}</DataContext>
}
