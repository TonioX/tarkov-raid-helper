import { useEffect, useRef, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { hasCount, hasLevel, hasMet, hasQuest, hasStory, hasTrader, isExcluded, isLocked, isMapOpen } from '../domain/availability.ts'
import { statusOf, type Status } from '../domain/filter.ts'
import { requiredCompletions } from '../domain/graph.ts'
import { compare, objectiveLabel, prereqLabel, statLabel } from '../domain/labels.ts'
import { keyNeeds } from '../domain/needs.ts'
import { chapterState, stepsOf } from '../domain/story.ts'
import type { Objective, Quest } from '../domain/types.ts'
import { useI18n, type Messages } from '../i18n/index.tsx'
import { useSituation } from '../state/available.ts'
import { useData } from '../state/data.tsx'
import { useMapHref, useQuestHref } from '../state/params.ts'
import { useProgress } from '../state/progress.tsx'
import { ItemChoice, ItemIcon, ItemName } from './ItemRef.tsx'
import { MapAccessNote } from './MapAccess.tsx'
import { EnglishName, MapNames, ObjectiveCount, QuestLink, QuestTags } from './QuestBits.tsx'
import { Segmented } from './Segmented.tsx'

const STATUSES: Status[] = ['todo', 'active', 'done']

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section><h3>{title}</h3>{children}</section>
}

function Detail({ label, ids }: { label: string; ids?: string[] }) {
  if (!ids) return null
  return (
    <details className="detail">
      <summary>{label} ({ids.length})</summary>
      <ul>{ids.map((id) => <li key={id}><ItemIcon id={id} /><span><ItemName id={id} /></span></li>)}</ul>
    </details>
  )
}

const flat = (sets?: string[][]) => sets && [...new Set(sets.flat())]

function conditions(o: Objective, t: Messages): string[] {
  const c = t.condition
  const out: string[] = []
  if (o.foundInRaid) out.push(c.foundInRaid)
  if (o.minDurability || o.maxDurability !== undefined) {
    out.push(c.durability(o.minDurability ?? 0, o.maxDurability ?? 100))
  }
  if (o.dogTagLevel) out.push(c.dogTag(o.dogTagLevel))
  if (o.distance) out.push(`${c.distance} ${compare(t, o.distance, ' m')}`)
  if (o.hours) out.push(c.hours(...o.hours))
  if (o.bodyParts) out.push(c.bodyParts(o.bodyParts.join(', ')))
  if (o.buildCategories) out.push(c.with(o.buildCategories.join(', ')))
  for (const s of o.buildStats ?? []) out.push(`${statLabel(t, s.stat)} ${compare(t, s)}`)
  return out
}

function ObjectiveItem({ quest, objective: o }: { quest: Quest; objective: Objective }) {
  const { t } = useI18n()
  const facts = conditions(o, t)
  const mapHref = useMapHref()
  const { mapBySlug } = useData()
  const maps = [...new Set(o.spots?.map((s) => s.map))]
  return (
    <li>
      <div className="objective-head">
        <span className="objective-type">{objectiveLabel(t, o.type)}</span>
        {o.optional && <span className="tag">{t.sheet.optional}</span>}
        {o.maps.length > 0 && <span className="objective-maps"><MapNames slugs={o.maps} /></span>}
        <ObjectiveCount objective={o} />
      </div>
      <p>{o.text}</p>
      {facts.length > 0 && <p className="hint">{facts.join(' · ')}</p>}
      {maps.length > 0 && (
        <p className="map-links">
          {maps.map((m) => (
            <Link key={m} {...mapHref(quest.slug, o, m)}>
              {t.sheet.onMap}{maps.length > 1 && ` ${mapBySlug.get(m)?.name}`}
            </Link>
          ))}
        </p>
      )}
      {o.items && <ItemChoice ids={o.items} />}
      {o.anyItem && <p className="hint">{t.sheet.anyItem}</p>}
      <Detail label={t.sheet.weapons} ids={o.weapons} />
      <Detail label={t.sheet.mods} ids={flat(o.mods)} />
      <Detail label={t.sheet.wearing} ids={flat(o.wearing)} />
      <Detail label={t.sheet.notWearing} ids={o.notWearing} />
      <Detail label={t.sheet.buildParts} ids={o.buildParts} />
    </li>
  )
}

function Requirement({ met, children }: { met: boolean; children: ReactNode }) {
  const { t } = useI18n()
  return (
    <li className={met ? 'requirement is-met' : 'requirement'}>
      <span role="img" aria-label={met ? t.met : t.unmet}>{met ? '✓' : '✗'}</span>
      <span>{children}</span>
    </li>
  )
}

function Availability({ quest }: { quest: Quest }) {
  const { t } = useI18n()
  const now = useSituation()
  if (statusOf(now.progress, quest) !== 'todo') return null
  if (isExcluded(now, quest)) return <p className="availability is-locked">{t.excluded}</p>
  const locked = isLocked(now, quest)
  return <p className={locked ? 'availability is-locked' : 'availability'}>{locked ? t.locked : t.available}</p>
}

function Prerequisites({ quest }: { quest: Quest }) {
  const { graph, traderBySlug, story } = useData()
  const { t } = useI18n()
  const { progress, setStatus, story: marks } = useProgress()
  const now = useSituation()
  // Only worth a line while the story still hides the trader.
  const host = now.story.traders.has(quest.trader)
    ? story.find((c) => stepsOf(c).some((s) => s.opens?.traders.includes(quest.trader))) : undefined
  const waited = quest.story && story.find((c) => c.slug === quest.story!.chapter)
  const followed = waited && chapterState(waited, marks).followed
  const missing = [...requiredCompletions(graph, quest.slug)]
    .map((slug) => graph.bySlug.get(slug)!)
    .filter((q) => statusOf(progress, q) !== 'done')
  const unlockers = graph.traderUnlocks.get(quest.trader) ?? []
  const free = !unlockers.length && !quest.requires.length && !quest.traderReqs.length && !quest.hiddenCondition && !quest.notes && !quest.level && !host && !waited
  return (
    <Section title={t.sheet.prerequisites}>
      {free && <p className="muted">{t.sheet.noPrerequisite}</p>}
      <ul className="plain">
        {unlockers.length > 0 && (
          <Requirement met={hasMet(now, quest.trader)}>
            {t.sheet.unlockedBy(traderBySlug.get(quest.trader)?.name ?? quest.trader)}{' '}
            {unlockers.map((q, i) => <span key={q.id}>{i > 0 && t.or}<QuestLink quest={q} /></span>)}
          </Requirement>
        )}
        {host && (
          <Requirement met={hasMet(now, quest.trader)}>
            {t.sheet.unlockedBy(traderBySlug.get(quest.trader)?.name ?? quest.trader)} <Link to={`/histoire/${host.slug}`}>{t.story.chapter(host.name)}</Link>
          </Requirement>
        )}
        {waited && quest.story!.step && followed && (
          <Requirement met={hasStory(now, quest)}>
            <Link to={`/histoire/${waited.slug}`}>{t.story.chapter(waited.name)}</Link>{t.colon}{quest.story!.text}
          </Requirement>
        )}
        {quest.level > 0 && <Requirement met={hasLevel(now, quest)}>{t.levelTitle(quest.level)}</Requirement>}
        {quest.traderReqs.map((r) => (
          <Requirement key={r.trader + r.kind} met={hasTrader(now, r)}>
            {traderBySlug.get(r.trader)?.name ?? r.trader}, {t.sheet.traderReq(r.kind === 'level')} {compare(t, r)}
          </Requirement>
        ))}
        {quest.questCounts?.map((c) => (
          <Requirement key={c.trader + c.level} met={hasCount(now, c)}>
            {t.sheet.questCount(c.count, traderBySlug.get(c.trader)?.name ?? c.trader, c.level)}
          </Requirement>
        ))}
        {quest.requires.map((r) => {
          const label = prereqLabel(t, r.status)
          return (
            <Requirement key={r.quest} met={hasQuest(now, r)}>
              <QuestLink quest={graph.bySlug.get(r.quest)!} />
              {label && <span className="muted"> ({label})</span>}
            </Requirement>
          )
        })}
      </ul>
      {waited && !(quest.story!.step && followed) && (
        <p className="hint">
          <Link to={`/histoire/${waited.slug}`}>{t.story.chapter(waited.name)}</Link>{t.colon}{quest.story!.text}. {quest.story!.step ? t.story.untracked : t.story.uncheckable}
        </p>
      )}
      {quest.notes && (
        <div className="warning">
          {t.sheet.notes}
          <ul lang="en">{quest.notes.map((note) => <li key={note}>{note}</li>)}</ul>
        </div>
      )}
      {quest.hiddenCondition && (
        <p className="warning">
          {t.sheet.hidden}
        </p>
      )}
      {statusOf(progress, quest) !== 'todo' && missing.length > 0 && (
        <button className="button" onClick={() => setStatus(missing.map((q) => q.id), 'done')}>
          {t.sheet.completeToo(missing.length)}
        </button>
      )}
    </Section>
  )
}

function RewardList({ quest }: { quest: Quest }) {
  const { traderBySlug } = useData()
  const { t } = useI18n()
  const r = quest.rewards
  const trader = (slug: string) => traderBySlug.get(slug)?.name ?? slug
  return (
    <Section title={t.sheet.rewards}>
      <ul className="plain rewards">
        {r.xp > 0 && <li>{t.sheet.xp(r.xp)}</li>}
        {r.standing.map((s) => (
          <li key={s.trader}>{trader(s.trader)} {t.sheet.standing(s.value)}</li>
        ))}
        {r.skills.map((s) => <li key={s.skill}>{s.skill} +{t.number(s.level)}</li>)}
        {r.traders.map((slug) => <li key={slug}>{t.sheet.unlocksTrader(trader(slug))}</li>)}
        {r.items.map((i, n) => (
          <li key={i.item + n} className="item-one">
            <ItemIcon id={i.item} />
            <span><ItemName id={i.item} />{i.count > 1 && <> <b className="count">×{t.number(i.count)}</b></>}</span>
          </li>
        ))}
        {r.offers.map((o, n) => (
          <li key={o.item + n} className="item-one">
            <ItemIcon id={o.item} />
            <span><ItemName id={o.item} /> <span className="muted">{t.sheet.soldBy(trader(o.trader), o.level)}</span></span>
          </li>
        ))}
        {r.crafts.map((id, n) => (
          <li key={id + n} className="item-one">
            <ItemIcon id={id} />
            <span><ItemName id={id} /> <span className="muted">{t.sheet.craft}</span></span>
          </li>
        ))}
      </ul>
    </Section>
  )
}

export function QuestPanel({ slug }: { slug: string }) {
  const { graph, traderBySlug, mapBySlug } = useData()
  const now = useSituation()
  const { t } = useI18n()
  const { progress, setStatus } = useProgress()
  const href = useQuestHref()
  const navigate = useNavigate()
  const panel = useRef<HTMLElement>(null)
  const quest = graph.bySlug.get(slug)

  useEffect(() => {
    panel.current?.scrollTo(0, 0)
    panel.current?.focus({ preventScroll: true })
  }, [slug])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) navigate(href(null), { preventScrollReset: true })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const close = (
    <Link to={href(null)} preventScrollReset className="button panel-close">{t.sheet.close}</Link>
  )

  if (!quest) {
    return (
      <aside className="panel" ref={panel} tabIndex={-1} aria-label={t.sheet.label}>
        <div className="panel-bar">{close}</div>
        <h2>{t.sheet.notFound}</h2>
        <p>{t.sheet.notFoundHelp(slug)}</p>
      </aside>
    )
  }

  const keys = keyNeeds([{ quest, objectives: quest.objectives }])
  const unlocks = graph.unlocks.get(slug) ?? []
  const closed = statusOf(progress, quest) === 'done' ? [] : quest.maps.flatMap((m) => mapBySlug.get(m) ?? []).filter((m) => !isMapOpen(now, m))

  return (
    <aside className="panel" ref={panel} tabIndex={-1} aria-label={`${t.sheet.label}, ${quest.name}`}>
      <div className="panel-bar">
        <Segmented
          label={t.filters.progress}
          options={STATUSES.map((s) => [s, t.status[s]] as const)}
          value={statusOf(progress, quest)}
          onChange={(s) => setStatus([quest.id], s)}
        />
        {close}
      </div>
      {quest.image && <img key={quest.id} className="panel-image" src={quest.image} alt="" />}
      <h2>{quest.name}</h2>
      <EnglishName quest={quest} />
      <p className="panel-facts">
        {traderBySlug.get(quest.trader)?.name}
        {quest.level > 0 && <> · {t.level(quest.level)}</>}
        {' · '}<MapNames slugs={quest.maps} /> <QuestTags quest={quest} />
      </p>
      <Availability quest={quest} />
      {closed.map((m) => <MapAccessNote key={m.slug} map={m} named />)}
      <p className="panel-links">
        <Link to={{ pathname: '/arbre', search: `chaine=${slug}&quete=${slug}` }}>{t.sheet.chain}</Link>
        {quest.wiki && <a href={quest.wiki} target="_blank" rel="noreferrer">{t.sheet.wiki}</a>}
      </p>

      <Section title={t.objectives(quest.objectives.length)}>
        <ol className="objectives">
          {quest.objectives.map((o) => <ObjectiveItem key={o.id} quest={quest} objective={o} />)}
        </ol>
      </Section>
      {keys.length > 0 && (
        <Section title={t.sheet.keys}>
          <ul className="plain">{keys.map((k) => <li key={k.key}><ItemChoice ids={k.items} /></li>)}</ul>
        </Section>
      )}
      <Prerequisites quest={quest} />
      {unlocks.length > 0 && (
        <Section title={t.sheet.unlocks}>
          <ul className="plain">{unlocks.map((q) => <li key={q.id}><QuestLink quest={q} /></li>)}</ul>
        </Section>
      )}
      {quest.fails.length > 0 && (
        <Section title={t.sheet.failsIf}>
          <ul className="plain">{quest.fails.map((f) => <li key={f}>{f}</li>)}</ul>
          <p className="hint">{quest.restartable ? t.sheet.restartable : t.sheet.notRestartable}</p>
        </Section>
      )}
      <RewardList quest={quest} />
    </aside>
  )
}
