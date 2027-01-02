import { Suspense } from 'react'
import { Link, NavLink, Route, Routes } from 'react-router'
import { ProfileBar } from './components/ProfileBar.tsx'
import { QuestPanel } from './components/QuestPanel.tsx'
import { Segmented } from './components/Segmented.tsx'
import type { FactionChoice } from './domain/filter.ts'
import { LANG_OPTIONS, useI18n } from './i18n/index.tsx'
import { SituationProvider } from './state/available.ts'
import { DataProvider, useData } from './state/data.tsx'
import { useParam } from './state/params.ts'
import { ProgressProvider, useProgress } from './state/progress.tsx'
import { views } from './views/index.ts'

function Header() {
  const { faction, setFaction } = useProgress()
  const { lang, setLang, t } = useI18n()
  const factions: Array<[FactionChoice, string]> = [['all', t.allFactions], ['BEAR', 'BEAR'], ['USEC', 'USEC']]
  return (
    <header className="header">
      <Link to="/" className="brand">Tarkov <span>{t.brand}</span></Link>
      <nav aria-label={t.viewsLabel}>
        {views.map((v) => (
          <NavLink key={v.to} to={v.to} end={v.to === '/'}>{t.views[v.label]}</NavLink>
        ))}
      </nav>
      <Segmented label={t.faction} options={factions} value={faction} onChange={setFaction} showLabel />
      <Segmented label={t.language} options={LANG_OPTIONS} value={lang} onChange={setLang} />
    </header>
  )
}

function Footer() {
  const { meta, quests } = useData()
  const { t } = useI18n()
  const date = new Date(meta.sourceUpdatedAt ?? meta.generatedAt)
  return (
    <footer className="footer">
      {t.footer(quests.length)}<a href="https://tarkov.dev">tarkov.dev</a>
      {t.footerDate(date.toLocaleDateString(t.locale, { day: 'numeric', month: 'long', year: 'numeric' }))}
    </footer>
  )
}

function Shell() {
  const { t } = useI18n()
  const open = useParam().get('quete')
  return (
    <>
    <ProfileBar />
    <div className={open ? 'body has-panel' : 'body'}>
      <main className="main">
        <Suspense fallback={<div className="notice" role="status">{t.loading}</div>}>
          <Routes>
            {views.map((v) => <Route key={v.path} path={v.path} element={<v.component />} />)}
            <Route path="*" element={
              <div className="notice">
                <h1>{t.notFound}</h1>
                <p><Link to="/">{t.seeAllQuests}</Link></p>
              </div>
            } />
          </Routes>
        </Suspense>
        <Footer />
      </main>
      {open && <QuestPanel slug={open} />}
    </div>
    </>
  )
}

export function App() {
  return (
    <ProgressProvider>
      <Header />
      <DataProvider><SituationProvider><Shell /></SituationProvider></DataProvider>
    </ProgressProvider>
  )
}
