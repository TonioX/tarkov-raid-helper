import { useEffect, useState } from 'react'
import type { Arsenal, ArsenalNames } from '../domain/weapon.ts'
import { useI18n } from '../i18n/index.tsx'

export interface ArsenalData { arsenal: Arsenal; names: ArsenalNames }

/** Weapons and parts, loaded only by the workbench. The two files always come from the same update. */
export function useArsenal(): { data: ArsenalData | null; failed: boolean; retry: () => void } {
  const { lang } = useI18n()
  const [data, setData] = useState<ArsenalData | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const abort = new AbortController()
    const load = async <T,>(file: string): Promise<T> => {
      const res = await fetch(`${import.meta.env.BASE_URL}data/${file}`, { signal: abort.signal })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.json() as Promise<T>
    }
    setFailed(false)
    Promise.all([load<Arsenal>('arsenal.json'), load<ArsenalNames>(`arsenal.${lang}.json`)])
      .then(([arsenal, names]) => {
        // One file cached from before an update: indexes would not match.
        if (arsenal.parts.length !== names.parts.length || arsenal.ammo.length !== names.ammo.length) throw new Error('mismatch')
        setData({ arsenal, names })
      })
      .catch(() => { if (!abort.signal.aborted) setFailed(true) })
    return () => abort.abort()
  }, [lang, attempt])
  return { data, failed, retry: () => setAttempt((n) => n + 1) }
}

const KEY = 'tarkov-raid-helper/builds'
export interface SavedBuild { name: string; code: string; ammo: string }

export function useSavedBuilds(): [SavedBuild[], (next: SavedBuild[]) => void] {
  const [builds, setBuilds] = useState<SavedBuild[]>(() => {
    try {
      const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
      return Array.isArray(raw)
        ? raw.filter((b): b is SavedBuild => ['name', 'code', 'ammo'].every((k) => typeof b?.[k] === 'string'))
        : []
    } catch {
      return []
    }
  })
  return [builds, (next) => {
    setBuilds(next)
    try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* Kept for this visit only. */ }
  }]
}
