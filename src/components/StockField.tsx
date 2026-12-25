import { NumberField } from './NumberField.tsx'
import type { Need } from '../domain/needs.ts'
import { MAX_HELD, type Held } from '../domain/stock.ts'
import { useI18n } from '../i18n/index.tsx'
import { useData } from '../state/data.tsx'
import { useProgress } from '../state/progress.tsx'

function Counter({ label, item, kind, value }: { label: string; item: string; kind: keyof Held; value: number }) {
  const { t } = useI18n()
  const { items } = useData()
  const { setHeld } = useProgress()
  const v = t.itemsView
  const name = v.heldFor(label, items[item]!.name)
  const change = (next: number) => setHeld(item, { [kind]: next })
  return (
    <div className="stock-field" role="group" aria-label={name}>
      <span>{label}</span>
      <div>
        <button aria-label={v.less} disabled={!value} onClick={() => change(value - 1)}>−</button>
        <NumberField label={name} value={value} min={0} max={MAX_HELD} onChange={change} />
        <button aria-label={v.more} disabled={value >= MAX_HELD} onClick={() => change(value + 1)}>+</button>
      </div>
    </div>
  )
}

/** Quantity already held. Items found in raid are counted apart when some request asks for them. */
export function StockField({ need, held }: { need: Pick<Need, 'items' | 'total' | 'foundInRaid'>; held: Held }) {
  const { itemsView: v } = useI18n().t
  const item = need.items[0]!
  const raid = need.foundInRaid > 0 || held.raid > 0
  const other = need.foundInRaid < need.total
  return (
    <>
      {raid && <Counter label={v.heldRaid} item={item} kind="raid" value={held.raid} />}
      {other && <Counter label={raid ? v.heldOther : v.held} item={item} kind="other" value={held.other} />}
    </>
  )
}
