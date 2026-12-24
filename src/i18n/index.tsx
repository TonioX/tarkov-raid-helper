import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react'
import { en } from './en.ts'
import { fr, type Messages } from './fr.ts'

export type { Messages }

/** Adding a language: one file here, one line below, one code in scripts/config.ts. */
const languages = { fr, en }
export type Lang = keyof typeof languages
export const LANG_OPTIONS: Array<[Lang, string]> = [['fr', 'FR'], ['en', 'EN']]

const KEY = 'tarkov-raid-helper/lang'
const isLang = (value: unknown): value is Lang => typeof value === 'string' && Object.hasOwn(languages, value)

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY)
    if (isLang(saved)) return saved
  } catch { /* Storage blocked: use the browser language. */ }
  return navigator.language.toLowerCase().startsWith('fr') ? 'fr' : 'en'
}

interface I18n { lang: Lang; t: Messages; setLang: (lang: Lang) => void }

const I18nContext = createContext<I18n | null>(null)

export function useI18n(): I18n {
  const value = use(I18nContext)
  if (!value) throw new Error('useI18n outside I18nProvider')
  return value
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState(initialLang)
  const t = languages[lang]

  useEffect(() => {
    document.documentElement.lang = lang
    document.title = t.title
    document.querySelector('meta[name="description"]')?.setAttribute('content', t.description)
  }, [lang, t])

  const value = useMemo<I18n>(() => ({
    lang,
    t,
    setLang: (next) => {
      setLang(next)
      try { localStorage.setItem(KEY, next) } catch { /* Kept for this visit only. */ }
    },
  }), [lang, t])

  return <I18nContext value={value}>{children}</I18nContext>
}
