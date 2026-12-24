import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { GearItem } from '../domain/gear.ts'
import type { Rarity, Reel as ReelName } from '../domain/roll.ts'
import { useI18n } from '../i18n/index.tsx'
import { large } from './Kit.tsx'

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

interface Props {
  reel: ReelName
  label: string
  item?: GearItem
  rarity?: Rarity
  /** Pictures that fly by, always the same few so the browser caches them. */
  decoys: GearItem[]
  /** Changes at each roll; 0 means shown as is. */
  spin: number
  duration: number
  locked: boolean
  onLock: () => void
  onLand: (reel: ReelName, element: HTMLElement) => void
  /** Running animations, so that the player can stop everything at once. */
  running: Set<Animation>
  /** Key that draws the weapon in the game. */
  hotkey?: string
  /** One-cell place, without a title bar. */
  small?: boolean
  children?: ReactNode
}

/** One place of the character screen: a strip of pictures slides and stops on the drawn item. */
export function Reel({
  reel, label, item, rarity, decoys, spin, duration, locked, onLock, onLand, running, hotkey, small, children,
}: Props) {
  const { t } = useI18n()
  const tile = useRef<HTMLLIElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const land = useRef(onLand)
  useEffect(() => { land.current = onLand })
  const wide = reel === 'primary' || reel === 'back'
  const [spinning, setSpinning] = useState(false)

  // Before paint: the drawn item must never flash before the strip starts moving.
  useLayoutEffect(() => {
    if (!spin || !duration || !strip.current) return
    const element = tile.current!
    setSpinning(true)
    const steps = strip.current.children.length - 1
    const axis = wide ? 'X' : 'Y'
    const animation = strip.current.animate([
      { transform: `translate${axis}(${steps * 100}%)`, easing: 'cubic-bezier(.12, .62, .18, 1)' },
      { transform: `translate${axis}(-5%)`, offset: 0.93, easing: 'ease-out' },
      { transform: `translate${axis}(0)` },
    ], { duration, fill: 'backwards' })
    running.add(animation)
    let gone = false
    animation.finished.then(() => {
      running.delete(animation)
      if (gone) return
      setSpinning(false)
      element.animate(
        [{ transform: 'scale(1.045)' }, { transform: 'scale(.99)', offset: 0.6 }, { transform: 'none' }],
        { duration: 260, easing: 'ease-out' },
      )
      land.current(reel, element)
    }, () => running.delete(animation))
    return () => { gone = true; animation.cancel() }
  }, [spin]) // eslint-disable-line -- one run per roll, whatever else changes

  // The strip moves backwards: the drawn item comes first and rests at the origin.
  const cells = [item, ...(spin && duration ? decoys : [])]
  const empty = !item && !spinning
  const lock = item && !spinning && (
    <button className="slot-lock" aria-pressed={locked} onClick={onLock}
      aria-label={t.roll.lock(item.short)} title={locked ? t.roll.locked : t.roll.lockHint}>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path d={locked ? 'M5 7V5a3 3 0 0 1 6 0v2' : 'M5 7V4a3 3 0 0 1 5.8-1'} fill="none" stroke="currentColor" strokeWidth="1.8" />
        <rect x="3" y="7" width="10" height="7" fill="currentColor" />
      </svg>
    </button>
  )
  return (
    <li
      ref={tile}
      title={small ? label : undefined}
      className={[
        'slot', `slot-${reel}`, small && 'is-small', spinning && 'is-spinning', locked && 'is-locked', empty && 'is-empty',
        !spinning && rarity && `is-${rarity}`,
      ].filter(Boolean).join(' ')}
    >
      {small ? <span className="sr-only">{label}</span> : <div className="slot-title"><span>{label}</span>{lock}</div>}
      <div className="slot-box" data-tint={!spinning ? item?.tint : undefined}>
        {empty && decoys[0] && <img className="slot-ghost" src={large(decoys[0].icon)} alt="" />}
        <div className="slot-window">
          <div ref={strip} className="slot-strip" style={{ flexDirection: wide ? 'row-reverse' : 'column-reverse' }}>
            {cells.map((cell, i) => (
              <div className="slot-cell" key={i ? `${i}` : cell?.id ?? 'none'} aria-hidden={i > 0}>
                {cell && <img src={i && !wide ? cell.icon : large(cell.icon)} alt="" />}
              </div>
            ))}
          </div>
        </div>
        {hotkey && !empty && <span className="slot-key" aria-hidden="true">{hotkey}</span>}
        {item && !spinning && <p className="slot-name" title={item.name}>{item.short}</p>}
        {!spinning && children}
        {small && lock}
      </div>
    </li>
  )
}
