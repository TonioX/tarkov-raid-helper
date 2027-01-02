import { lazy, Suspense, useMemo } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { ItemChoice } from '../components/ItemRef.tsx'
import { MapAccessNote, RailMap } from '../components/MapAccess.tsx'
import { StepToggle } from '../components/StepToggle.tsx'
import { DoneToggle, ObjectiveCount, QuestLink, QuestTags } from '../components/QuestBits.tsx'
import { ParamSelect, SearchBox, StatusSelect, useStatusFilter } from '../components/Toolbar.tsx'
import { ANY_MAP, filterQuests } from '../domain/filter.ts'
import { objectiveLabel } from '../domain/labels.ts'
import { keyNeeds, questNeeds, sumNeeds } from '../domain/needs.ts'
import { objectivesOn, spotsOn, type PlacedSpot } from '../domain/spots.ts'
import { useI18n } from '../i18n/index.tsx'
import { asQuest, stepsOf } from '../domain/story.ts'
import { useMyQuests, useStoryQuests } from '../state/available.ts'
import { useData } from '../state/data.tsx'
import { useMapHref, useParam, useQuestHref } from '../state/params.ts'
import { useProgress } from '../state/progress.tsx'

const QuestMap = lazy(() => import('../components/QuestMap.tsx'))

const withoutObjective = (search: string) => {
  const params = new URLSearchParams(search)
  params.delete('objectif')
  return params.toString()
}

export function MapsView() {
  const { quests, maps, traders, traderBySlug, graph, story } = useData()
  const { progress } = useProgress()
  const mine = useMyQuests()
  const chapters = useStoryQuests()
  const { t } = useI18n()
  const { search: query, state, key } = useLocation()
  const { get } = useParam()
  const search = get('q')
  const trader = get('marchand')
  const objectiveId = get('objectif')
  const openQuest = get('quete')
  const navigate = useNavigate()
  const questHref = useQuestHref()
  const mapHref = useMapHref()
  const status = useStatusFilter()
  const current = useParams().carte ?? maps[0]!.slug

  const candidates = useMemo(
    () => filterQuests([...chapters, ...mine], { status, search, trader }, progress),
    [chapters, mine, status, search, trader, progress],
  )
  const rail = [...maps, { slug: ANY_MAP, name: t.mapsView.anyMap }]
  const map = rail.find((m) => m.slug === current)
  const roaming = map && 'bosses' in map ? map.bosses.filter((b) => b.roams) : []

  const entries = useMemo(
    () => candidates
      .map((quest) => ({ quest, objectives: objectivesOn(quest, current) }))
      .filter((e) => e.objectives.length),
    [candidates, current],
  )
  // The open quest stays on the map even when the filters hide it from the list.
  const focused = useMemo(() => {
    const asked = graph.bySlug.get(openQuest)
    if (asked || !objectiveId) return asked
    const step = story.flatMap(stepsOf).find((s) => s.id === objectiveId)
    return [...chapters, ...quests].find((q) => q.objectives.some((o) => o.id === objectiveId))
      // A step further on than the next ones.
      ?? (step && asQuest(story.find((c) => stepsOf(c).includes(step))!, [step]))
  }, [graph, openQuest, objectiveId, chapters, quests, story])
  const spots = useMemo<PlacedSpot[]>(() => {
    const shown = entries.map((e) => e.quest)
    if (focused && !shown.some((q) => q.slug === focused.slug)) shown.push(focused)
    return spotsOn(shown, current, progress)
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
            <RailMap map={m} />
            <span className="rail-count">{candidates.filter((q) => objectivesOn(q, m.slug).length).length}</span>
          </Link>
        ))}
      </nav>
      <div className="content">
        <h1>{map?.name ?? t.mapsView.unknown}</h1>
        {map && 'exits' in map && <MapAccessNote map={map} />}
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
              exits={'exits' in map ? map.exits : []}
              bossZones={'bossZones' in map ? map.bossZones : []}
              quest={focused?.slug ?? ''}
              objective={objectiveId}
              focusKey={state?.focus ? key : ''}
              onOpen={(slug) => navigate(questHref(slug), { preventScrollReset: true })}
            />
          </Suspense>
          <p className="hint">
            {spots.length > 0 && `${t.mapsView.legend} `}
            {unplaced > 0 && !('undrawn' in map) && t.mapsView.unplaced(unplaced)}
          </p>
          {roaming.length > 0 && <p className="hint">{t.bosses.roaming(roaming)}</p>}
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
              {quest.chapter ? <span /> : <DoneToggle quest={quest} />}
              <div>
                <p className="map-quest-head">
                  <QuestLink quest={quest} /> <QuestTags quest={quest} />
                  <span className="muted">{quest.chapter ? t.story.title : traderBySlug.get(quest.trader)?.name}</span>
                </p>
                <ul className="map-objectives">
                  {objectives.map((o) => (
                    <li key={o.id}>
                      {quest.chapter ? <StepToggle step={o} /> : <span className="objective-type">{objectiveLabel(t, o.type)}</span>}
                      <span>{o.text} {!quest.chapter && <ObjectiveCount objective={o} />}{o.optional && <span className="muted"> {t.mapsView.optional}</span>}
                        {o.spots?.some((s) => s.map === current) && <>
                          {' '}<Link className="on-map" {...mapHref(quest.chapter ? null : quest.slug, o, current)}>{t.sheet.onMap}</Link>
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
