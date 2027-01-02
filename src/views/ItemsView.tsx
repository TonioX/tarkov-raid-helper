import { useMemo, useState } from 'react'
import { Hideout } from '../components/Hideout.tsx'
import { ItemChoice } from '../components/ItemRef.tsx'
import { QuestLink } from '../components/QuestBits.tsx'
import { StockField } from '../components/StockField.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { ParamSelect, SearchBox } from '../components/Toolbar.tsx'
import { normalize, statusOf } from '../domain/filter.ts'
import { hideoutNeeds, nextLevel } from '../domain/hideout.ts'
import { questNeeds, sumNeeds, type HideoutUse, type Need as AnyNeed, type NeedKind, type NeedUse } from '../domain/needs.ts'
import { heldFor, missingOf } from '../domain/stock.ts'
import { asQuests, chapterState } from '../domain/story.ts'
import { useI18n } from '../i18n/index.tsx'
import { useMyQuests, useSituation } from '../state/available.ts'
import { useData } from '../state/data.tsx'
import { useParam } from '../state/params.ts'
import { useProgress } from '../state/progress.tsx'

const KINDS: NeedKind[] = ['hand', 'place', 'find', 'build', 'use']

const USES_SHOWN = 5

type Need = AnyNeed<NeedUse | HideoutUse>

const SOURCES = { all: '', quests: 'quetes', story: 'histoire', hideout: 'planque' } as const
type Source = keyof typeof SOURCES

/** Quests and hideout levels asking for the item. */
const askers = (need: Need) =>
  new Set(need.uses.map((u) => ('quest' in u ? u.quest : `${u.station.slug}:${u.level}`))).size

function NeedRow({ need }: { need: Need }) {
  const { t } = useI18n()
  const { stock } = useProgress()
  const held = heldFor(need, stock)
  const missing = missingOf(need, held)
  const [all, setAll] = useState(false)
  const uses = all || need.uses.length <= USES_SHOWN + 1 ? need.uses : need.uses.slice(0, USES_SHOWN)
  return (
    <li>
      <div className="need-item"><ItemChoice ids={need.items} limit={3} /></div>
      <div className="need-stock">{need.items.length === 1 && <StockField need={need} held={held} />}</div>
      <div className="need-total">
        {missing ? <b>{t.number(missing)}</b> : <b className="is-complete">{t.itemsView.complete}</b>}
        {missing > 0 && missing < need.total && <small>{t.itemsView.left(need.total)}</small>}
        {missing > 0 && need.foundInRaid > 0 && (
          <span>{need.foundInRaid === need.total ? t.itemsView.allInRaid : t.itemsView.someInRaid(need.foundInRaid)}</span>
        )}
      </div>
      <ul className="need-uses">
        {uses.map((u) => (
          <li key={'quest' in u ? u.objective.id : `${u.station.slug}:${u.level}:${u.foundInRaid}`}>
            {'quest' in u ? <QuestLink quest={u.quest} /> : <span>{t.hideout.station(u.station.name, u.level)}</span>}
            <span className="muted">{t.number(u.count)} {t.itemsView.kind[u.kind]}</span>
          </li>
        ))}
        {uses.length < need.uses.length && (
          <li>
            <button className="text-button" onClick={() => setAll(true)}>
              {t.item.more(need.uses.length - uses.length)}
            </button>
          </li>
        )}
      </ul>
    </li>
  )
}

export function ItemsView() {
  const { items, traders, hideout: stations, story: chapters } = useData()
  const { progress, faction, hideout, availableOnly, stock, story } = useProgress()
  const now = useSituation()
  const mine = useMyQuests()
  const { lang, t } = useI18n()
  const { get, set } = useParam()
  const search = get('q')
  const asked = get('pour')
  const source = (Object.keys(SOURCES) as Source[]).find((s) => SOURCES[s] === asked) ?? 'all'
  const givenByTraders = source === 'all' || source === 'quests'
  // These two only make sense for quests.
  const kind = givenByTraders ? get('usage') as NeedKind | '' : ''
  const trader = givenByTraders ? get('marchand') : ''
  const fir = get('raid') === 'oui'
  const sort = get('tri')
  const missingOnly = get('stock') === 'manque'

  const needs = useMemo(() => {
    const words = normalize(search).split(/\s+/).filter(Boolean)
    const forQuests = !givenByTraders ? [] : mine
      .filter((q) => statusOf(progress, q) !== 'done' && (!trader || q.trader === trader))
      .flatMap(questNeeds)
      .filter((n) => !kind || n.kind === kind)
    // What the story asks to find in a raid is read or handed over at once: only the rest is worth keeping.
    const states = chapters.map((c) => chapterState(c, story)).filter((s) => !s.finished && (s.followed || !availableOnly))
    const forStory = source === 'quests' || source === 'hideout' || trader ? [] : asQuests(states, 'left')
      .flatMap(questNeeds).filter((n) => n.kind !== 'find' && (!kind || n.kind === kind))
    const forHideout = source === 'quests' || source === 'story' || kind || trader ? [] : stations.flatMap((s) => {
      const left = hideoutNeeds(s, hideout)
      if (!availableOnly) return left
      const next = nextLevel(s, stations, hideout, now)
      return next?.ready ? left.filter((u) => u.level === next.level) : []
    })
    const uses = [...forQuests, ...forStory, ...forHideout].filter((n) => !fir || n.foundInRaid)
    const name = (n: Need) => items[n.items[0]!]!.name
    return sumNeeds(uses)
      .filter((n) => !words.length || n.items.some((id) => {
        const text = normalize(`${items[id]!.name} ${items[id]!.short}`)
        return words.every((w) => text.includes(w))
      }))
      .sort((a, b) => (sort === 'nom' ? 0 : sort === 'quantite' ? b.total - a.total : askers(b) - askers(a))
        || name(a).localeCompare(name(b), lang))
  }, [mine, items, progress, stations, hideout, chapters, story, givenByTraders, availableOnly, now, source, search, kind, trader, fir, sort, lang])

  const shown = missingOnly ? needs.filter((n) => missingOf(n, heldFor(n, stock))) : needs
  const single = shown.filter((n) => n.items.length === 1)
  const choice = shown.filter((n) => n.items.length > 1)

  return (
    <div className="content">
      <h1>{t.itemsView.title}</h1>
      <Segmented
        label={t.itemsView.source}
        options={(Object.keys(SOURCES) as Source[]).map((s) => [s, t.itemsView.sources[s]] as const)}
        value={source}
        onChange={(s) => set({ pour: SOURCES[s] || null })}
      />
      {(source === 'all' || source === 'hideout') && <Hideout key={source} open={source === 'hideout'} />}
      <div className="toolbar">
        <SearchBox placeholder={t.filters.searchItem} />
        {givenByTraders && <>
        <ParamSelect label={t.itemsView.usage} param="usage" options={[
          ['', t.filters.allMasculine], ...KINDS.map((k): [string, string] => [k, t.itemsView.usages[k]]),
        ]} />
        <ParamSelect label={t.filters.trader} param="marchand" options={[
          ['', t.filters.allMasculine], ...traders.map((tr): [string, string] => [tr.slug, tr.name]),
        ]} />
        </>}
        <ParamSelect label={t.itemsView.origin} param="raid" options={[['', t.filters.allFeminine], ['oui', t.condition.foundInRaid]]} />
        <ParamSelect label={t.itemsView.stock} param="stock" options={[['', t.itemsView.stockAll], ['manque', t.itemsView.stockMissing]]} />
        <ParamSelect label={t.itemsView.sortBy} param="tri" options={[
          ['', t.itemsView.sortQuests], ['quantite', t.itemsView.sortQuantity], ['nom', t.itemsView.sortName],
        ]} />
      </div>
      <p className="result-count" role="status">
        {t.needs(shown.length)} {t.itemsView.scopes[source]}
        {availableOnly && (source === 'all' || source === 'hideout') && ` ${t.itemsView.scopeAvailable}`}
      </p>
      {faction === 'all' && givenByTraders && (
        <p className="warning">
          {t.itemsView.factionWarning}
        </p>
      )}
      {single.length > 0 && <>
        <h2 className="group-title">{t.itemsView.precise} <span>{single.length}</span></h2>
        <p className="hint">{t.itemsView.stockHelp}</p>
        <ul className="needs">{single.map((n) => <NeedRow key={n.key} need={n} />)}</ul>
      </>}
      {choice.length > 0 && <>
        <h2 className="group-title">{t.itemsView.choice} <span>{choice.length}</span></h2>
        <ul className="needs">{choice.map((n) => <NeedRow key={n.key} need={n} />)}</ul>
      </>}
      {!shown.length && <p className="empty">{t.itemsView.none}</p>}
    </div>
  )
}
