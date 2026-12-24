import { useMemo, useState } from 'react'
import type { GearData } from '../domain/gear.ts'
import { useI18n } from '../i18n/index.tsx'
import { large } from './Kit.tsx'

const KEY = 'tarkov-raid-helper/knife'

function saved(): string {
  try {
    return localStorage.getItem(KEY) ?? ''
  } catch {
    return ''
  }
}

/** The knife depends on the edition of the game the player owns: chosen once, never drawn. */
export function KnifeSlot({ gear }: { gear: GearData }) {
  const { lang, t } = useI18n()
  const [id, setId] = useState(saved)
  const knives = useMemo(
    () => gear.items.filter((i) => i.slot === 'melee').sort((a, b) => a.name.localeCompare(b.name, lang)),
    [gear, lang],
  )
  const knife = knives.find((k) => k.id === id)
  const choose = (next: string) => {
    setId(next)
    try { localStorage.setItem(KEY, next) } catch { /* Kept for this visit only. */ }
  }
  return (
    <li className={knife ? 'slot slot-melee' : 'slot slot-melee is-empty'}>
      <div className="slot-title"><span>{t.roll.slots.melee}</span></div>
      <div className="slot-box" data-tint={knife?.tint}>
        {knife
          ? <div className="slot-cell"><img key={knife.id} src={large(knife.icon)} alt="" /></div>
          : knives[0] && <img className="slot-ghost" src={large(knives[0].icon)} alt="" />}
        <select aria-label={t.roll.chooseKnife} value={knife?.id ?? ''} onChange={(e) => choose(e.target.value)}>
          <option value="">{t.roll.chooseKnife}</option>
          {knives.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
        </select>
      </div>
    </li>
  )
}
