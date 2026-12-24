import { useEffect, useState } from 'react'
import type { GearData } from '../domain/gear.ts'
import { useI18n } from '../i18n/index.tsx'

/** Trader stock, loaded only by the raid planner. */
export function useGear(): { gear: GearData | null; failed: boolean; retry: () => void } {
  const { lang } = useI18n()
  const [gear, setGear] = useState<GearData | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const abort = new AbortController()
    setFailed(false)
    fetch(`${import.meta.env.BASE_URL}data/gear.${lang}.json`, { signal: abort.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<GearData>
      })
      .then(setGear)
      .catch(() => { if (!abort.signal.aborted) setFailed(true) })
    return () => abort.abort()
  }, [lang, attempt])
  return { gear, failed, retry: () => setAttempt((n) => n + 1) }
}
