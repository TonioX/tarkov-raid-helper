import { Fragment, useMemo } from 'react'
import { DoneToggle, EnglishName, MapNames, QuestLink, QuestTags } from '../components/QuestBits.tsx'
import { ParamSelect, SearchBox, StatusSelect, useStatusFilter } from '../components/Toolbar.tsx'
import { ANY_MAP, filterQuests, statusOf } from '../domain/filter.ts'
import { loyaltyOf } from '../domain/graph.ts'
import { questNeeds } from '../domain/needs.ts'
import type { Quest } from '../domain/types.ts'
import { useI18n } from '../i18n/index.tsx'
import { useMyQuests } from '../state/available.ts'
import { useData } from '../state/data.tsx'
import { useParam } from '../state/params.ts'
import { useProgress } from '../state/progress.tsx'

interface Group { key: string; title: string; quests: Quest[] }

function QuestRow({ quest, showTrader }: { quest: Quest; showTrader: boolean }) {
  const { traderBySlug } = useData()
  const { t } = useI18n()
  const open = useParam().get('quete') === quest.slug
  const loyalty = loyaltyOf(quest)
  const needs = questNeeds(quest).reduce((sum, n) => sum + n.count, 0)
  return (
    <li className={open ? 'quest-row is-open' : 'quest-row'}>
      <DoneToggle quest={quest} />
      <div className="quest-name">
        <QuestLink quest={quest} /> <QuestTags quest={quest} />
        <EnglishName quest={quest} />
      </div>
      <div className="quest-where">
        {showTrader && <span>{traderBySlug.get(quest.trader)?.name}</span>}
        <span><MapNames slugs={quest.maps} /></span>
      </div>
      <div className="quest-size">
        <span>{[loyalty && t.loyalty(loyalty), quest.level > 0 && t.levelShort(quest.level)].filter(Boolean).join(' · ')}</span>
        <span>{t.objectives(quest.objectives.length)}</span>
        <span>{needs > 0 ? t.itemCount(needs) : ''}</span>
      </div>
    </li>
  )
}

export function QuestsView() {
  const { traders, maps } = useData()
  const { progress, setAvailableOnly } = useProgress()
  const mine = useMyQuests()
  const { t } = useI18n()
  const { get, set } = useParam()
  const status = useStatusFilter()
  const trader = get('marchand')
  const map = get('carte')
  const search = get('q')
  const by = get('groupe') || 'marchand'

  const shown = useMemo(
    () => filterQuests(mine, { trader, map, search, status }, progress),
    [mine, trader, map, search, status, progress],
  )

  const groups = useMemo<Group[]>(() => {
    if (by === 'carte') {
      return [...maps, { slug: '', name: t.noMap }].map((m) => ({
        key: m.slug,
        title: m.name,
        quests: shown.filter((q) => (m.slug ? q.maps.includes(m.slug) : !q.maps.length)),
      })).filter((g) => g.quests.length && (!map || g.key === map || (map === ANY_MAP && !g.key)))
    }
    if (by === 'niveau') {
      const levels = [...new Set(shown.map((q) => q.level))].sort((a, b) => a - b)
      return levels.map((level) => ({
        key: String(level),
        title: level ? t.levelTitle(level) : t.noLevel,
        quests: shown.filter((q) => q.level === level),
      }))
    }
    return traders
      .map((tr) => ({ key: tr.slug, title: tr.name, quests: shown.filter((q) => q.trader === tr.slug) }))
      .filter((g) => g.quests.length)
  }, [by, map, maps, shown, traders, t])

  return (
    <div className="with-rail">
      <nav className="rail" aria-label={t.filters.traders}>
        <button aria-pressed={!trader} onClick={() => set({ marchand: null })}>
          <span className="rail-name">{t.filters.allTraders}</span>
          <span className="rail-count">{mine.length}</span>
        </button>
        {traders.map((tr) => {
          const own = mine.filter((q) => q.trader === tr.slug)
          if (!own.length) return null
          const done = own.filter((q) => statusOf(progress, q) === 'done').length
          return (
            <button key={tr.slug} aria-pressed={trader === tr.slug} onClick={() => set({ marchand: tr.slug })}>
              <img src={tr.image} alt="" width={36} height={36} />
              <span className="rail-name">{tr.name}</span>
              <span className="rail-count">{done > 0 && `${done}/`}{own.length}</span>
            </button>
          )
        })}
      </nav>

      <div className="content">
        <h1 className="sr-only">{t.views.quests}</h1>
        <div className="toolbar">
          <SearchBox placeholder={t.filters.searchQuest} />
          <ParamSelect label={t.filters.map} param="carte" options={[
            ['', t.filters.allFeminine],
            ...maps.map((m): [string, string] => [m.slug, m.name]),
            [ANY_MAP, t.noMap],
          ]} />
          <StatusSelect />
          <ParamSelect label={t.filters.groupBy} param="groupe" options={[
            ['marchand', t.filters.trader], ['carte', t.filters.map], ['niveau', t.filters.byLevel],
          ]} />
        </div>
        <p className="result-count" role="status">{t.quests(shown.length)}</p>
        {groups.map((g) => (
          <Fragment key={g.key}>
            <h2 className="group-title">{g.title} <span>{g.quests.length}</span></h2>
            <ul className="quest-list">
              {g.quests.map((q) => <QuestRow key={q.id} quest={q} showTrader={by !== 'marchand'} />)}
            </ul>
          </Fragment>
        ))}
        {!shown.length && (
          <div className="empty">
            <p>{t.filters.none}</p>
            <button className="button" onClick={() => {
              set({ q: null, carte: null, marchand: null, statut: null })
              setAvailableOnly(false)
            }}>
              {t.filters.clear}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
