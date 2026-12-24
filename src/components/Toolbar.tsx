import { useEffect, useState } from 'react'
import { useI18n } from '../i18n/index.tsx'
import { useParam } from '../state/params.ts'

/** Local state while typing: the URL follows, so it never lags behind the keys. */
export function SearchBox({ placeholder }: { placeholder: string }) {
  const { get, set } = useParam()
  const inUrl = get('q')
  const [text, setText] = useState(inUrl)
  const [pushed, setPushed] = useState(inUrl)
  if (inUrl !== pushed) { // Changed from outside (back button, reset).
    setPushed(inUrl)
    setText(inUrl)
  }
  useEffect(() => {
    if (text === pushed) return
    const timer = setTimeout(() => { setPushed(text); set({ q: text }) }, 150)
    return () => clearTimeout(timer)
  }, [text, pushed, set])
  return (
    <input
      type="search"
      className="search"
      value={text}
      placeholder={placeholder}
      aria-label={placeholder}
      onChange={(e) => setText(e.target.value)}
    />
  )
}

interface SelectProps {
  label: string
  param: string
  options: Array<[string, string]>
}

/** The first option is the default and leaves the URL clean. */
export function ParamSelect({ label, param, options }: SelectProps) {
  const { get, set } = useParam()
  const fallback = options[0]![0]
  return (
    <label className="select">
      <span>{label}</span>
      <select value={get(param) || fallback} onChange={(e) => set({ [param]: e.target.value === fallback ? null : e.target.value })}>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
  )
}

const STATUSES = ['open', 'active', 'done', 'all'] as const

export function StatusSelect() {
  const { t } = useI18n()
  return (
    <ParamSelect
      label={t.filters.progress}
      param="statut"
      options={STATUSES.map((s) => [s, t.filters.statuses[s]])}
    />
  )
}

export function useStatusFilter(): (typeof STATUSES)[number] {
  const value = useParam().get('statut')
  return STATUSES.find((s) => s === value) ?? 'open'
}
