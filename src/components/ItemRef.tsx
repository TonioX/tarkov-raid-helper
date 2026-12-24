import { useState } from 'react'
import { useI18n } from '../i18n/index.tsx'
import { useData } from '../state/data.tsx'

export function ItemIcon({ id }: { id: string }) {
  const item = useData().items[id]
  return (
    <span className="item-icon">
      {item && <img src={item.icon} alt="" loading="lazy" width={40} height={40} />}
    </span>
  )
}

export function ItemName({ id }: { id: string }) {
  const item = useData().items[id]
  if (!item) return <>{id}</>
  return item.wiki
    ? <a href={item.wiki} target="_blank" rel="noreferrer">{item.name}</a>
    : <>{item.name}</>
}

/** One item, or a list of accepted alternatives that expands. */
export function ItemChoice({ ids, limit = 4 }: { ids: string[]; limit?: number }) {
  const { t } = useI18n()
  const [all, setAll] = useState(false)
  if (ids.length === 1) {
    return <span className="item-one"><ItemIcon id={ids[0]!} /><span><ItemName id={ids[0]!} /></span></span>
  }
  // Hiding a single entry would save no room.
  const shown = all || ids.length <= limit + 1 ? ids : ids.slice(0, limit)
  return (
    <div className="item-choice">
      <p className="hint">{t.item.anyOf(ids.length)}</p>
      <ul>
        {shown.map((id) => <li key={id}><ItemIcon id={id} /><span><ItemName id={id} /></span></li>)}
      </ul>
      {shown.length < ids.length && (
        <button className="text-button" onClick={() => setAll(true)}>
          {t.item.more(ids.length - shown.length)}
        </button>
      )}
    </div>
  )
}
