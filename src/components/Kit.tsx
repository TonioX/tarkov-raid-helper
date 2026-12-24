import type { ReactNode } from 'react'
import type { Slot } from '../domain/gear.ts'
import { ROUNDS, type GearPick, type Purchase, type RaidPlan, type Use, type WeaponPick } from '../domain/raid.ts'
import { useI18n } from '../i18n/index.tsx'
import { useData } from '../state/data.tsx'
import { ItemIcon, ItemName } from './ItemRef.tsx'
import { QuestLink } from './QuestBits.tsx'

const MEDICAL: Slot[] = ['medkit', 'heavyBleed', 'fracture', 'painkiller', 'surgery']

/** Pictures are keyed by address, so a previous item never lingers while the next one loads.
    Icons are 64 px wide: tiles need the large picture of the same item. */
export const large = (icon: string) => icon.replace(/-icon\.webp$/, '-512.webp')

function useShown(pick: { id: string; buy?: Purchase }) {
  const known = useData().items[pick.id]
  return {
    name: known?.name ?? pick.buy?.item.name ?? '',
    short: known?.short ?? pick.buy?.item.short ?? '',
    icon: pick.buy?.item.icon ?? known?.icon ?? '',
    wiki: known?.wiki,
  }
}

function Price({ buy }: { buy?: Purchase }) {
  const { t } = useI18n()
  const { traderBySlug } = useData()
  if (!buy) return <span className="tile-price is-missing">{t.raid.notSold}</span>
  const trader = traderBySlug.get(buy.offer.trader)
  return (
    <span className="tile-price">
      {trader && <img src={trader.image} alt={trader.name} title={trader.name} width={20} height={20} />}
      {t.loyalty(buy.offer.level)} <b>{t.raid.price(buy.offer.price)}</b>
    </span>
  )
}

function UsedBy({ uses }: { uses: Use[] }) {
  const { t } = useI18n()
  const quests = [...new Set(uses.map((u) => u.quest))]
  if (!quests.length) return null
  return (
    <p className="tile-for">
      {t.raid.requiredBy} {quests.map((q, i) => <span key={q.id}>{i > 0 && ', '}<QuestLink quest={q} /></span>)}
    </p>
  )
}

function WeaponTile({ pick }: { pick: WeaponPick }) {
  const { t } = useI18n()
  const { items } = useData()
  const { name, short, icon, wiki } = useShown(pick)
  return (
    <li className={pick.uses.length ? 'tile tile-weapon is-required' : 'tile tile-weapon'}>
      <span className="tile-slot">{t.raid.slots[pick.slot]}</span>
      <div className="tile-picture"><img key={large(icon)} src={large(icon)} alt="" loading="lazy" /></div>
      <div className="tile-text">
        <p className="tile-name" title={name}>
          {wiki ? <a href={wiki} target="_blank" rel="noreferrer">{short}</a> : short}
        </p>
        <Price buy={pick.buy} />
        {pick.mods.length > 0 && (
          <p className="tile-mods">
            {t.raid.with} {pick.mods.slice(0, 3).map((m) => m.map((id) => items[id]?.short).join(' + ')).join(t.or)}
            {pick.mods.length > 3 && '…'}
          </p>
        )}
        <UsedBy uses={pick.uses} />
        {pick.others.length > 0 && (
          <details className="detail">
            <summary>{t.raid.others(pick.others.length)}</summary>
            <ul>{pick.others.map((id) => <li key={id}><ItemIcon id={id} /><span><ItemName id={id} /></span></li>)}</ul>
          </details>
        )}
      </div>
      {pick.ammo && (
        <div className="tile-ammo">
          <img key={pick.ammo.item.icon} src={pick.ammo.item.icon} alt="" loading="lazy" width={44} height={44} />
          <div>
            <p><b>{t.raid.rounds(ROUNDS)}</b> {pick.ammo.item.short}</p>
            <p className="muted">{t.raid.penetration(pick.ammo.item.power)}</p>
          </div>
          <Price buy={pick.ammo} />
        </div>
      )}
    </li>
  )
}

function GearTile({ pick, small }: { pick: GearPick; small?: boolean }) {
  const { t } = useI18n()
  const { name, short, icon, wiki } = useShown(pick)
  const armored = pick.slot === 'body' || pick.slot === 'carrier' || pick.slot === 'head'
  const power = pick.buy?.item.power
  return (
    <li className={['tile', small && 'tile-small', pick.uses.length > 0 && 'is-required'].filter(Boolean).join(' ')}>
      <span className="tile-slot">{t.raid.slots[pick.slot]}</span>
      {armored && !!power && <span className="tile-badge">{t.raid.armorClass(power)}</span>}
      {pick.slot === 'backpack' && !!power && <span className="tile-badge">{t.raid.cells(power)}</span>}
      <div className="tile-picture"><img key={small ? icon : large(icon)} src={small ? icon : large(icon)} alt="" loading="lazy" /></div>
      <div className="tile-text">
        <p className="tile-name" title={name}>
          {wiki ? <a href={wiki} target="_blank" rel="noreferrer">{short}</a> : short}
        </p>
        <Price buy={pick.buy} />
        <UsedBy uses={pick.uses} />
      </div>
    </li>
  )
}

/** Laid out like the character screen of the game, places always in the same order. */
export function Kit({ plan }: { plan: RaidPlan }) {
  const { t } = useI18n()
  const at = (slot: Slot) => plan.gear.find((g) => g.slot === slot)
  const place = (slot: Slot, optional = false): ReactNode => {
    const pick = at(slot)
    if (pick) return <GearTile key={slot} pick={pick} />
    if (optional) return null
    return (
      <li key={slot} className="tile is-empty">
        <span className="tile-slot">{t.raid.slots[slot]}</span>
        <p>{plan.barred.includes(slot) ? t.raid.barred : t.raid.nothing}</p>
      </li>
    )
  }
  const medical = MEDICAL.flatMap((slot) => at(slot) ?? [])
  return (
    <div className="kit">
      <ul className="kit-weapons">{plan.weapons.map((w) => <WeaponTile key={w.slot + w.id} pick={w} />)}</ul>
      <ul className="kit-row">
        {place('head')}{place('face', true)}{place('eyes', true)}{place('headset')}{place('backpack')}
      </ul>
      <ul className="kit-row">
        {at('carrier') ? place('carrier') : <>{place('body')}{place('rig')}</>}
      </ul>
      {medical.length > 0 && (
        <ul className="kit-row kit-medical">{medical.map((g) => <GearTile key={g.slot} pick={g} small />)}</ul>
      )}
    </div>
  )
}

interface PackTileProps { ids: string[]; count?: number; note?: string; required?: boolean }

/** Something to carry or to bring back. Alternatives open under the first one. */
export function PackTile({ ids, count, note, required }: PackTileProps) {
  const { t } = useI18n()
  const item = useData().items[ids[0]!]
  if (!item) return null
  return (
    <li className={required ? 'tile tile-pack is-required' : 'tile tile-pack'}>
      {count !== undefined && <span className="tile-badge">×{t.number(count)}</span>}
      <div className="tile-picture"><img key={large(item.icon)} src={large(item.icon)} alt="" loading="lazy" /></div>
      <div className="tile-text">
        <p className="tile-name">
          {item.wiki ? <a href={item.wiki} target="_blank" rel="noreferrer">{item.name}</a> : item.name}
        </p>
        {note && <p className="muted">{note}</p>}
        {ids.length > 1 && (
          <details className="detail">
            <summary>{t.raid.orOthers(ids.length - 1)}</summary>
            <ul>{ids.slice(1).map((id) => <li key={id}><ItemIcon id={id} /><span><ItemName id={id} /></span></li>)}</ul>
          </details>
        )}
      </div>
    </li>
  )
}
