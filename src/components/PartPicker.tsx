import { useEffect, useMemo, useRef, useState } from 'react'
import type { Offer } from '../domain/gear.ts'
import { normalize } from '../domain/filter.ts'
import { blockers, partAt, type Part, type PartIndex, type Path, type Slot, type Tree, type Weapon } from '../domain/weapon.ts'
import { useI18n } from '../i18n/index.tsx'
import type { ArsenalData } from '../state/arsenal.ts'
import { useData } from '../state/data.tsx'

export const picture = (id: string, size: 'icon' | '512' = '512') => `https://assets.tarkov.dev/${id}-${size}.webp`

type Sort = 'recoil' | 'ergonomics' | 'spread' | 'weight' | 'price' | 'name'
const SORTS: Sort[] = ['recoil', 'ergonomics', 'spread', 'weight', 'price', 'name']

interface Props {
  data: ArsenalData
  weapon: Weapon
  tree: Tree
  path: Path
  slot: Slot
  offerOf: (part: Part) => Offer | undefined
  onPick: (part: PartIndex | null) => void
  onPreview: (part: PartIndex | null | undefined) => void
  onClose: () => void
}

/** Everything that fits in one place, with what each part changes. */
export function PartPicker({ data: { arsenal, names }, weapon, tree, path, slot, offerOf, onPick, onPreview, onClose }: Props) {
  const { t, lang } = useI18n()
  const { traderBySlug } = useData()
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<Sort>('recoil')
  const [mine, setMine] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => { field.current?.focus({ preventScroll: true }) }, [])
  const current = partAt(tree, path)

  const rows = useMemo(() => {
    const words = normalize(search).split(/\s+/).filter(Boolean)
    const value: Record<Sort, (p: Part, i: number) => number | string> = {
      recoil: (p) => p.recoil ?? 0,
      ergonomics: (p) => -(p.ergonomics ?? 0),
      spread: (p) => (p.spread ?? 0) - (p.accuracy ?? 0),
      weight: (p) => p.weight,
      price: (p) => offerOf(p)?.price ?? Infinity,
      name: (_, i) => names.parts[i]![1],
    }
    return arsenal.lists[slot.list]!
      .map((index) => ({ index, part: arsenal.parts[index]!, offer: offerOf(arsenal.parts[index]!) }))
      .filter(({ index, offer }) => (!mine || offer) && words.every((w) => normalize(names.parts[index]!.join(' ')).includes(w)))
      .map((r) => ({ ...r, blocked: blockers(arsenal, weapon, tree, path, r.index) }))
      .sort((a, b) => {
        const [x, y] = [value[sort](a.part, a.index), value[sort](b.part, b.index)]
        const order = typeof x === 'string' ? x.localeCompare(String(y), lang) : x === y ? 0 : x - Number(y)
        return Number(!!a.blocked.length) - Number(!!b.blocked.length) || order
          || names.parts[a.index]![1].localeCompare(names.parts[b.index]![1], lang)
      })
  }, [search, sort, mine, arsenal, names, slot, weapon, tree, path, offerOf, lang])

  const signed = (v: number, digits = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toLocaleString(t.locale, { maximumFractionDigits: digits })}`
  const tone = (v: number, better: 'more' | 'less') => (v === 0 ? 'is-none' : (v > 0) === (better === 'more') ? 'is-better' : 'is-worse')

  return (
    <section className="picker" aria-label={names.slots[slot.name]} onKeyDown={(e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose() }
    }}>
      <header>
        <button className="button" onClick={onClose}>← {t.weapon.back}</button>
        <h2>{names.slots[slot.name]} <span>{rows.length}</span></h2>
        <input ref={field} type="search" className="search" value={search} placeholder={t.weapon.searchPart} aria-label={t.weapon.searchPart}
          onChange={(e) => setSearch(e.target.value)} />
        <label className="select">
          <span>{t.itemsView.sortBy}</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            {SORTS.map((s) => <option key={s} value={s}>{t.weapon.sorts[s]}</option>)}
          </select>
        </label>
        <label className="picker-mine">
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> {t.weapon.mine}
        </label>
      </header>
      <ul onPointerLeave={() => onPreview(undefined)}>
        {current !== undefined && (
          <li>
            <button className="part is-remove" onClick={() => onPick(null)} onPointerEnter={() => onPreview(null)} onFocus={() => onPreview(null)}>
              {t.weapon.remove(names.parts[current]![1])}{slot.required && <small> {t.weapon.requiredSlot}</small>}
            </button>
          </li>
        )}
        {rows.map(({ index, part, offer, blocked }) => {
          const [name, short] = names.parts[index]!
          const spread = -(part.accuracy ?? 0) * 100
          return (
            <li key={index}>
              <button
                className={index === current ? 'part is-current' : 'part'}
                aria-pressed={index === current}
                disabled={blocked.length > 0}
                onClick={() => onPick(index)}
                onPointerEnter={() => onPreview(index)}
                onFocus={() => onPreview(index)}
              >
                <img src={picture(part.id, 'icon')} alt="" loading="lazy" width={52} height={52} />
                <span className="part-name"><b>{short}</b><small>{blocked.length ? t.weapon.blockedBy(blocked.map((b) => names.parts[b]![1]).join(', ')) : name}</small></span>
                <span className={tone(part.recoil ?? 0, 'less')}><small>{t.weapon.sorts.recoil}</small>{signed((part.recoil ?? 0) * 100)} %</span>
                <span className={tone(part.ergonomics ?? 0, 'more')}><small>{t.weapon.sorts.ergonomics}</small>{signed(part.ergonomics ?? 0)}</span>
                <span className={tone(spread, 'less')}>
                  <small>{t.weapon.sorts.spread}</small>
                  {part.spread ? `${(part.spread * 100 / 2.9089).toLocaleString(t.locale, { maximumFractionDigits: 2 })} MOA` : `${signed(spread)} %`}
                </span>
                <span><small>{part.capacity ? t.weapon.stats9.capacity : t.weapon.sorts.weight}</small>{part.capacity ?? `${part.weight.toLocaleString(t.locale, { maximumFractionDigits: 2 })} kg`}</span>
                <span className="part-price">
                  {offer
                    ? <><small>{traderBySlug.get(offer.trader)?.name} {t.loyalty(offer.level)}</small>{t.raid.price(offer.price)}</>
                    : <small>{part.offers ? t.weapon.locked : t.weapon.notSold}</small>}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {!rows.length && <p className="empty">{t.weapon.noPart}</p>}
    </section>
  )
}
