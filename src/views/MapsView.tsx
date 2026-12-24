import { lazy, Suspense, useMemo } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import type { PlacedSpot } from '../components/QuestMap.tsx'
import { ItemChoice } from '../components/ItemRef.tsx'
import { DoneToggle, ObjectiveCount, QuestLink, QuestTags } from '../components/QuestBits.tsx'
import { ParamSelect, SearchBox, StatusSelect, useStatusFilter } from '../components/Toolbar.tsx'
import { ANY_MAP, filterQuests, statusOf } from '../domain/filter.ts'
import { objectiveLabel } from '../domain/labels.ts'
import { keyNeeds, questNeeds, sumNeeds } from '../domain/needs.ts'
import type { Objective, Quest } from '../domain/types.ts'
import { useI18n } from '../i18n/index.tsx'
import { useMyQuests } from '../state/available.ts'
import { useData } from '../state/data.tsx'
import { useMapHref, useParam, useQuestHref } from '../state/params.ts'
import { useProgress } from '../state/progress.tsx'

const QuestMap = lazy(() => import('../components/QuestMap.tsx'))

/** Raid objectives with no map: they progress wherever you play. */
const ANYWHERE = new Set(['shoot', 'extract', 'experience', 'useItem'])

const objectivesOn = (quest: Quest, map: string): Objective[] =>
  quest.objectives.filter((o) =>
    map === ANY_MAP ? !o.maps.length && ANYWHERE.has(o.type) : o.maps.includes(map))

const withoutObjective = (search: string) => {
  const params = new URLSearchParams(search)
  params.delete('objectif')
  return params.toString()
}

export function MapsView() {
  const { quests, maps, traders, traderBySlug, graph } = useData()
  const { progress } = useProgress()
  const mine = useMyQuests()
  const { t } = useI18n()
  const { search: query, state, key } = useLocation()
  const { get } = useParam()
  const search = get('q')
  const trader = get('marchand')
  const objectiveId = get('objectif')
  const navigate = useNavigate()
  const questHref = useQuestHref()
  const mapHref = useMapHref()
  const status = useStatusFilter()
  const current = useParams().carte ?? maps[0]!.slug

  const candidates = useMemo(
    () => filterQuests(mine, { status, search, trader }, progress),
    [mine, status, search, trader, progress],
  )
  const rail = [...maps, { slug: ANY_MAP, name: t.mapsView.anyMap }]
  const map = rail.find((m) => m.slug === current)

  const entries = useMemo(
    () => candidates
      .map((quest) => ({ quest, objectives: objectivesOn(quest, current) }))
      .filter((e) => e.objectives.length),
    [candidates, current],
  )
  // The open quest stays on the map even when the filters hide it from the list.
  const focused = graph.bySlug.get(get('quete'))
    ?? (objectiveId ? quests.find((q) => q.objectives.some((o) => o.id === objectiveId)) : undefined)
  const spots = useMemo<PlacedSpot[]>(() => {
    const shown = entries.map((e) => e.quest)
    if (focused && !shown.includes(focused)) shown.push(focused)
    return shown.flatMap((quest) => quest.objectives.flatMap((objective, i) =>
      (objective.spots ?? []).filter((s) => s.map === current).map((spot) => (
        { quest, objective, spot, rank: i + 1, status: statusOf(progress, quest) }))))
  }, [entries, focused, current, progress])
  const unplaced = entries.flatMap((e) => e.objectives)
    .filter((o) => !o.spots?.some((s) => s.map === current)).length
  const keys = keyNeeds(entries)
  const gear = sumNeeds(entries.flatMap(({ quest, objectives }) =>
    questNeeds(quest).filter((n) =>
      (n.kind === 'place' || n.kind === 'use') && objectives.includes(n.objective))))

  return (
    <div className="with-rail">
      <nav className="rail" aria-label={t.filters.maps}>
        {rail.map((m) => (
          <Link
            key={m.slug}
            to={{ pathname: `/cartes/${m.slug}`, search: withoutObjective(query) }}
            aria-current={m.slug === current ? 'page' : undefined}
          >
            <span className="rail-name">{m.name}</span>
            <span className="rail-count">{candidates.filter((q) => objectivesOn(q, m.slug).length).length}</span>
          </Link>
        ))}
      </nav>
      <div className="content">
        <h1>{map?.name ?? t.mapsView.unknown}</h1>
        <div className="toolbar">
          <SearchBox placeholder={t.filters.searchQuest} />
          <ParamSelect label={t.filters.trader} param="marchand" options={[
            ['', t.filters.allMasculine], ...traders.map((tr): [string, string] => [tr.slug, tr.name]),
          ]} />
          <StatusSelect />
        </div>
        <p className="result-count" role="status">
          {t.quests(entries.length)}
          {status !== 'active' && ` · ${t.mapsView.raidTip}`}
        </p>

        {map && current !== ANY_MAP && <>
          <Suspense fallback={<div className="map-frame map-loading" role="status">{t.loadingMap}</div>}>
            <QuestMap
              key={current}
              map={current}
              name={map.name}
              spots={spots}
              quest={focused?.slug ?? ''}
              objective={objectiveId}
              focusKey={state?.focus ? key : ''}
              onOpen={(slug) => navigate(questHref(slug), { preventScrollReset: true })}
            />
          </Suspense>
          <p className="hint">
            {spots.length > 0 && `${t.mapsView.legend} `}
            {unplaced > 0 && t.mapsView.unplaced(unplaced)}
          </p>
        </>}

        {(keys.length > 0 || gear.length > 0) && (
          <details className="loadout" open={status === 'active'}>
            <summary>{t.mapsView.bring(gear.length, keys.length)}</summary>
            <div className="loadout-columns">
              {gear.length > 0 && (
                <section>
                  <h3>{t.mapsView.gear}</h3>
                  <ul className="plain">
                    {gear.map((n) => (
                      <li key={n.key} className="loadout-row">
                        <ItemChoice ids={n.items} /><b className="count">×{t.number(n.total)}</b>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {keys.length > 0 && (
                <section>
                  <h3>{t.sheet.keys}</h3>
                  <ul className="plain">
                    {keys.map((k) => (
                      <li key={k.key} className="loadout-row">
                        <ItemChoice ids={k.items} /><span className="muted">{t.quests(k.quests.length)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </details>
        )}

        <ul className="map-quests">
          {entries.map(({ quest, objectives }) => (
            <li key={quest.id}>
              <DoneToggle quest={quest} />
              <div>
                <p className="map-quest-head">
                  <QuestLink quest={quest} /> <QuestTags quest={quest} />
                  <span className="muted">{traderBySlug.get(quest.trader)?.name}</span>
                </p>
                <ul className="map-objectives">
                  {objectives.map((o) => (
                    <li key={o.id}>
                      <span className="objective-type">{objectiveLabel(t, o.type)}</span>
                      <span>{o.text} <ObjectiveCount objective={o} />{o.optional && <span className="muted"> {t.mapsView.optional}</span>}
                        {o.spots?.some((s) => s.map === current) && <>
                          {' '}<Link className="on-map" {...mapHref(quest.slug, o, current)}>{t.sheet.onMap}</Link>
                        </>}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          ))}
        </ul>
        {!entries.length && <p className="empty">{t.mapsView.none}</p>}
      </div>
    </div>
  )
}
