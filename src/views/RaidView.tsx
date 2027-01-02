import { lazy, Suspense, useMemo } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { Kit, PackTile } from '../components/Kit.tsx'
import { MapAccessNote, RailMap } from '../components/MapAccess.tsx'
import { ObjectiveCount, QuestLink, QuestTags } from '../components/QuestBits.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { StepToggle } from '../components/StepToggle.tsx'
import { isLocked } from '../domain/availability.ts'
import { ANY_MAP, forFaction, statusOf } from '../domain/filter.ts'
import { luggageOf } from '../domain/luggage.ts'
import { questNeeds, sumNeeds } from '../domain/needs.ts'
import { planRaid, suggestQuests, type Budget, type Entry } from '../domain/raid.ts'
import { isAnywhere, objectivesOn, spotsOn } from '../domain/spots.ts'
import type { Quest } from '../domain/types.ts'
import { useI18n } from '../i18n/index.tsx'
import { useSituation, useStoryQuests } from '../state/available.ts'
import { useData } from '../state/data.tsx'
import { useGear } from '../state/gear.ts'
import { useParam, useQuestHref } from '../state/params.ts'
import { useProgress } from '../state/progress.tsx'

const QuestMap = lazy(() => import('../components/QuestMap.tsx'))

/** Value of `quetes` when everything is unticked: no value means "suggest for me". */
const NOTHING = 'aucune'

export default function RaidView() {
  const { t } = useI18n()
  const { quests, maps, traderBySlug } = useData()
  const { progress, faction, profile } = useProgress()
  const { gear, failed, retry } = useGear()
  const { get, set } = useParam()
  const { search } = useLocation()
  const navigate = useNavigate()
  const questHref = useQuestHref()
  const now = useSituation()
  const current = useParams().carte ?? 'customs'
  const map = maps.find((m) => m.slug === current)
  const budget: Budget = get('budget') === 'eco' ? 'cheap' : 'best'
  const picked = get('quetes')

  const chapters = useStoryQuests()
  const open = useMemo(() => [...chapters, ...forFaction(quests, faction)
    .filter((q) => statusOf(progress, q) !== 'done' && !isLocked(now, q))], [chapters, quests, faction, progress, now])
  const entries = useMemo<Entry[]>(() => open
    .map((quest) => ({
      quest,
      objectives: [...objectivesOn(quest, current), ...objectivesOn(quest, ANY_MAP)],
    }))
    .filter((e) => e.objectives.length), [open, current])

  const suggested = useMemo(
    () => (gear ? suggestQuests(entries, current, gear, now).map((q) => q.slug) : []),
    [entries, current, gear, now],
  )
  const selected = useMemo(
    () => new Set(picked ? picked.split(',') : suggested),
    [picked, suggested],
  )
  const chosen = useMemo(() => entries.filter((e) => selected.has(e.quest.slug)), [entries, selected])
  const plan = useMemo(() => (gear ? planRaid(chosen, gear, now, budget) : null), [chosen, gear, now, budget])
  const spots = useMemo(() => spotsOn(chosen.map((e) => e.quest), current, progress), [chosen, current, progress])

  const toggle = (quest: Quest) => {
    const next = new Set(chosen.map((e) => e.quest.slug))
    if (!next.delete(quest.slug)) next.add(quest.slug)
    set({ quetes: [...next].join(',') || NOTHING })
  }

  // Only this map's share of each quest matters here.
  const needs = chosen.flatMap(({ quest, objectives }) => questNeeds(quest).filter((n) =>
    objectives.includes(n.objective) || (!n.objective.maps.length && (n.kind === 'find' || n.foundInRaid))))
  const { access, keys, bring, carried } = map ? luggageOf(chosen, map) : { access: [], keys: [], bring: [], carried: [] }
  const collect = sumNeeds(needs.filter((n) => n.kind === 'find' || (n.kind === 'hand' && n.foundInRaid)))
  const questItems = (type: string) => chosen.flatMap(({ objectives }) =>
    objectives.filter((o) => o.type === type && !o.optional).flatMap((o) => o.items ?? []))
  const retrieved = questItems('findQuestItem')

  const list = (title: string, rows: Entry[]) => rows.length > 0 && (
    <>
      <h3>{title}</h3>
      <ul className="raid-quests">
        {rows.map(({ quest, objectives }) => (
          <li key={quest.id} className={selected.has(quest.slug) ? 'is-taken' : undefined}>
            <label className="done-toggle">
              <input type="checkbox" checked={selected.has(quest.slug)} onChange={() => toggle(quest)}
                aria-label={t.raid.take(quest.name)} />
            </label>
            <div>
              <p className="map-quest-head">
                <QuestLink quest={quest} /> <QuestTags quest={quest} />
                <span className="muted">{quest.chapter ? t.story.title : traderBySlug.get(quest.trader)?.name}</span>
              </p>
              {selected.has(quest.slug) && (
                <ul className="raid-objectives">
                  {objectives.map((o) => (
                    <li key={o.id} className={quest.chapter && 'has-toggle'}>
                      {quest.chapter && <StepToggle step={o} />}
                      <span>{o.text} {!quest.chapter && <ObjectiveCount objective={o} />}
                      {o.optional && <span className="muted"> {t.mapsView.optional}</span>}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  )

  if (!map) {
    return <div className="notice"><h1>{t.mapsView.unknown}</h1><p><Link to="/raid">{t.raid.title}</Link></p></div>
  }

  return (
    <div className="with-rail">
      <nav className="rail" aria-label={t.filters.maps}>
        {maps.map((m) => {
          const keep = new URLSearchParams(search)
          keep.delete('quetes')
          keep.delete('quete')
          return (
            <Link key={m.slug} to={{ pathname: `/raid/${m.slug}`, search: keep.toString() }}
              aria-current={m.slug === current ? 'page' : undefined}>
              <RailMap map={m} />
              <span className="rail-count">{open.filter((q) => objectivesOn(q, m.slug).length).length}</span>
            </Link>
          )
        })}
      </nav>
      <div className="content">
        <h1>{t.raid.heading(map.name)}</h1>
        <MapAccessNote map={map} />
        <ul className="briefing">
          <li><b>{t.raid.duration(map.duration)}</b></li>
          {plan?.hours && <li className="is-timed"><b>{t.condition.hours(...plan.hours)}</b></li>}
          {map.bosses.map((boss) => (
            <li key={boss.name}>
              <img src={boss.image} alt="" loading="lazy" width={44} height={44} />
              <span>{boss.name}<b>{Math.round(boss.chance * 100)} %</b></span>
            </li>
          ))}
        </ul>
        <p className="hint">{t.raid.basis(profile.level)}</p>

        {plan && plan.conflicts.length > 0 && (
          <div className="warning" role="alert">
            <p><b>{t.raid.conflicts}</b></p>
            <ul>
              {plan.conflicts.map((c) => (
                <li key={c.objective.id + c.kind}>
                  <QuestLink quest={c.quest} /> : {t.raid.conflict[c.kind]}. {c.objective.text}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="raid-columns">
          <section>
            <div className="raid-head">
              <h2>{t.raid.quests} <span>{chosen.length}/{entries.length}</span></h2>
              <button className="button" disabled={!picked} onClick={() => set({ quetes: null })}>{t.raid.suggest}</button>
              <button className="button" disabled={!chosen.length} onClick={() => set({ quetes: NOTHING })}>{t.raid.clear}</button>
            </div>
            {list(t.raid.onMap, entries.filter((e) => e.objectives.some((o) => !isAnywhere(o))))}
            {list(t.raid.anywhere, entries.filter((e) => e.objectives.every(isAnywhere)))}
            {!entries.length && <p className="empty">{t.raid.noQuest}</p>}
          </section>

          <section>
            <div className="raid-head">
              <h2>{t.raid.kit}</h2>
              <Segmented label={t.raid.budget} value={budget}
                options={[['best', t.raid.best], ['cheap', t.raid.cheap]]}
                onChange={(b) => set({ budget: b === 'cheap' ? 'eco' : null })} />
            </div>
            {failed && !gear && (
              <p className="warning" role="alert">
                {t.raid.gearFailed} <button className="text-button" onClick={retry}>{t.retry}</button>
              </p>
            )}
            {!plan && !failed && <p role="status" className="muted">{t.loading}</p>}
            {plan && (
              <>
                <Link
                  className="button raid-roll"
                  to={{
                    pathname: '/equipement',
                    search: new URLSearchParams({ raid: current, quetes: chosen.map((e) => e.quest.slug).join(',') }).toString(),
                  }}
                  state={{ roll: true }}
                >
                  {t.raid.roll}
                </Link>
                <Kit plan={plan} />
                <p className="raid-total">{t.raid.total} <b>{t.raid.price(plan.total)}</b></p>
              </>
            )}

            {(bring.length > 0 || carried.length > 0 || keys.length > 0 || access.length > 0) && (
              <>
                <h2>{t.raid.bring}</h2>
                <ul className="pack">
                  {access.map((id) => <PackTile key={id} ids={[id]} note={t.raid.access} required />)}
                  {keys.map((k) => <PackTile key={k.key} ids={k.items} note={t.quests(k.quests.length)} />)}
                  {bring.map((n) => <PackTile key={n.key} ids={n.items} count={n.total} />)}
                  {carried.map((id, i) => <PackTile key={id + i} ids={[id]} note={t.raid.questItem} />)}
                </ul>
              </>
            )}
            {(retrieved.length > 0 || collect.length > 0) && (
              <>
                <h2>{t.raid.collect}</h2>
                <ul className="pack">
                  {retrieved.map((id, i) => <PackTile key={id + i} ids={[id]} note={t.raid.questItem} />)}
                  {collect.map((n) => <PackTile key={n.key} ids={n.items} count={n.total} />)}
                </ul>
              </>
            )}
          </section>
        </div>

        <Suspense fallback={<div className="map-frame map-loading" role="status">{t.loadingMap}</div>}>
          <QuestMap key={current} map={current} name={map.name} spots={spots} exits={map.exits} bossZones={map.bossZones} quest={get('quete')} objective=""
            focusKey="" onOpen={(slug) => navigate(questHref(slug), { preventScrollReset: true })} />
        </Suspense>
      </div>
    </div>
  )
}
