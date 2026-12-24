import { useMemo, useState } from 'react'
import { ItemChoice } from '../components/ItemRef.tsx'
import { QuestLink } from '../components/QuestBits.tsx'
import { ParamSelect, SearchBox } from '../components/Toolbar.tsx'
import { normalize, statusOf } from '../domain/filter.ts'
import { questNeeds, sumNeeds, type Need, type NeedKind } from '../domain/needs.ts'
import { useI18n } from '../i18n/index.tsx'
import { useMyQuests } from '../state/available.ts'
import { useData } from '../state/data.tsx'
import { useParam } from '../state/params.ts'
import { useProgress } from '../state/progress.tsx'

const KINDS: NeedKind[] = ['hand', 'place', 'find', 'build', 'use']

const USES_SHOWN = 5

const questCount = (need: Need) => new Set(need.uses.map((u) => u.quest)).size

function NeedRow({ need }: { need: Need }) {
  const { t } = useI18n()
  const [all, setAll] = useState(false)
  const uses = all || need.uses.length <= USES_SHOWN + 1 ? need.uses : need.uses.slice(0, USES_SHOWN)
  return (
    <li>
      <div className="need-item"><ItemChoice ids={need.items} limit={3} /></div>
      <div className="need-total">
        <b>{t.number(need.total)}</b>
        {need.foundInRaid > 0 && (
          <span>{need.foundInRaid === need.total ? t.itemsView.allInRaid : t.itemsView.someInRaid(need.foundInRaid)}</span>
        )}
      </div>
      <ul className="need-uses">
        {uses.map((u) => (
          <li key={u.objective.id}>
            <QuestLink quest={u.quest} />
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
  const { items, traders } = useData()
  const { progress, faction } = useProgress()
  const mine = useMyQuests()
  const { lang, t } = useI18n()
  const { get } = useParam()
  const search = get('q')
  const kind = get('usage') as NeedKind | ''
  const trader = get('marchand')
  const fir = get('raid') === 'oui'
  const sort = get('tri')

  const needs = useMemo(() => {
    const words = normalize(search).split(/\s+/).filter(Boolean)
    const uses = mine
      .filter((q) => statusOf(progress, q) !== 'done' && (!trader || q.trader === trader))
      .flatMap(questNeeds)
      .filter((n) => (!kind || n.kind === kind) && (!fir || n.foundInRaid))
    const name = (n: Need) => items[n.items[0]!]!.name
    return sumNeeds(uses)
      .filter((n) => !words.length || n.items.some((id) => {
        const text = normalize(`${items[id]!.name} ${items[id]!.short}`)
        return words.every((w) => text.includes(w))
      }))
      .sort((a, b) => (sort === 'nom' ? 0 : sort === 'quantite' ? b.total - a.total : questCount(b) - questCount(a))
        || name(a).localeCompare(name(b), lang))
  }, [mine, items, progress, search, kind, trader, fir, sort, lang])

  const single = needs.filter((n) => n.items.length === 1)
  const choice = needs.filter((n) => n.items.length > 1)

  return (
    <div className="content">
      <h1>{t.itemsView.title}</h1>
      <div className="toolbar">
        <SearchBox placeholder={t.filters.searchItem} />
        <ParamSelect label={t.itemsView.usage} param="usage" options={[
          ['', t.filters.allMasculine], ...KINDS.map((k): [string, string] => [k, t.itemsView.usages[k]]),
        ]} />
        <ParamSelect label={t.filters.trader} param="marchand" options={[
          ['', t.filters.allMasculine], ...traders.map((tr): [string, string] => [tr.slug, tr.name]),
        ]} />
        <ParamSelect label={t.itemsView.origin} param="raid" options={[['', t.filters.allFeminine], ['oui', t.condition.foundInRaid]]} />
        <ParamSelect label={t.itemsView.sortBy} param="tri" options={[
          ['', t.itemsView.sortQuests], ['quantite', t.itemsView.sortQuantity], ['nom', t.itemsView.sortName],
        ]} />
      </div>
      <p className="result-count" role="status">
        {t.needs(needs.length)} {t.itemsView.scope}
      </p>
      {faction === 'all' && (
        <p className="warning">
          {t.itemsView.factionWarning}
        </p>
      )}
      {single.length > 0 && <>
        <h2 className="group-title">{t.itemsView.precise} <span>{single.length}</span></h2>
        <ul className="needs">{single.map((n) => <NeedRow key={n.key} need={n} />)}</ul>
      </>}
      {choice.length > 0 && <>
        <h2 className="group-title">{t.itemsView.choice} <span>{choice.length}</span></h2>
        <ul className="needs">{choice.map((n) => <NeedRow key={n.key} need={n} />)}</ul>
      </>}
      {!needs.length && <p className="empty">{t.itemsView.none}</p>}
    </div>
  )
}
