import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '../i18n/index.tsx'

export interface Series { key: string; name: string; color: string; values: number[] }
export interface Reference { value: number; label: string }

interface Props {
  title: string
  distances: number[]
  series: Series[]
  references: Reference[]
  format: (v: number) => string
  /** Fixed top of the axis, or the data decide. */
  top?: number
}

const HEIGHT = 330
const PAD = { top: 14, right: 118, bottom: 34, left: 46 }

const niceStep = (span: number, count: number) => {
  const raw = span / count
  const unit = 10 ** Math.floor(Math.log10(raw))
  return [1, 2, 5, 10].map((m) => m * unit).find((s) => s >= raw)!
}

/** Lines over distance. The crosshair follows the pointer, or the arrow keys. */
export function RangeChart({ title, distances, series, references, format, top }: Props) {
  const { t } = useI18n()
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(720)
  const [at, setAt] = useState<number | null>(null)
  useLayoutEffect(() => {
    const resize = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry!.contentRect.width)))
    resize.observe(box.current!)
    return () => resize.disconnect()
  }, [])

  const narrow = width < 520
  const right = narrow ? 24 : PAD.right
  const far = distances.at(-1)!
  const highest = Math.max(...series.flatMap((s) => s.values), 1)
  const step = niceStep(top ?? highest * 1.08, 5)
  const yMax = top ?? Math.ceil((highest * 1.04) / step) * step
  const x = (d: number) => PAD.left + (d / far) * (width - PAD.left - right)
  const y = (v: number) => PAD.top + (1 - v / yMax) * (HEIGHT - PAD.top - PAD.bottom)
  const xStep = niceStep(far, narrow ? 4 : 8)

  // Names at the end of the lines, pushed apart when they would touch.
  const labels = useMemo(() => {
    const sorted = series.map((s) => ({ s, y: y(s.values.at(-1)!) })).sort((a, b) => a.y - b.y)
    sorted.forEach((l, i) => { if (i) l.y = Math.max(l.y, sorted[i - 1]!.y + 16) })
    const over = (sorted.at(-1)?.y ?? 0) - (HEIGHT - PAD.bottom)
    if (over > 0) for (const l of sorted) l.y -= over
    return sorted
  }, [series, width, yMax]) // eslint-disable-line -- y only depends on these

  const seek = (clientX: number) => {
    const left = box.current!.getBoundingClientRect().left
    const d = ((clientX - left - PAD.left) / (width - PAD.left - right)) * far
    setAt(distances.reduce((best, v, i) => (Math.abs(v - d) < Math.abs(distances[best]! - d) ? i : best), 0))
  }
  const ranked = at === null ? [] : [...series].sort((a, b) => b.values[at]! - a.values[at]!)
  const tipLeft = at === null ? 0 : x(distances[at]!)

  return (
    <div className="chart" ref={box}>
      <svg
        width={width} height={HEIGHT} role="img" aria-label={title} tabIndex={0}
        onPointerMove={(e) => seek(e.clientX)} onPointerDown={(e) => seek(e.clientX)} onPointerLeave={() => setAt(null)}
        onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          const move = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
          if (!move) return
          e.preventDefault()
          setAt((i) => Math.min(distances.length - 1, Math.max(0, (i ?? 0) + move * 5)))
        }}
      >
        {Array.from({ length: Math.floor(yMax / step) + 1 }, (_, i) => i * step).map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={width - right} y1={y(v)} y2={y(v)} className="chart-grid" />
            <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end">{format(v)}</text>
          </g>
        ))}
        {Array.from({ length: Math.floor(far / xStep) + 1 }, (_, i) => i * xStep).map((d) => (
          <text key={d} x={x(d)} y={HEIGHT - 12} textAnchor="middle">{d} m</text>
        ))}
        {references.filter((r) => r.value <= yMax).map((r) => (
          <g key={r.label}>
            <line x1={PAD.left} x2={width - right} y1={y(r.value)} y2={y(r.value)} className="chart-reference" />
            <text x={PAD.left + 6} y={y(r.value) - 5} className="chart-reference-label">{r.label}</text>
          </g>
        ))}
        {series.map((s) => (
          <polyline key={s.key} points={s.values.map((v, i) => `${x(distances[i]!).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}
            fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {!narrow && labels.map(({ s, y: ly }) => (
          <g key={s.key}>
            <circle cx={width - right} cy={y(s.values.at(-1)!)} r={4.5} fill={s.color} className="chart-dot" />
            <text x={width - right + 10} y={ly + 4} className="chart-label">{s.name}</text>
          </g>
        ))}
        {at !== null && (
          <g pointerEvents="none">
            <line x1={tipLeft} x2={tipLeft} y1={PAD.top} y2={HEIGHT - PAD.bottom} className="chart-cross" />
            {series.map((s) => <circle key={s.key} cx={tipLeft} cy={y(s.values[at]!)} r={5} fill={s.color} className="chart-dot" />)}
          </g>
        )}
      </svg>
      {at !== null && (
        <div className="chart-tip" style={tipLeft > width / 2 ? { right: width - tipLeft + 14 } : { left: tipLeft + 14 }}>
          <p>{t.weapon.atDistance(distances[at]!)}</p>
          {ranked.map((s) => <p key={s.key}><i style={{ background: s.color }} /><b>{format(s.values[at]!)}</b> {s.name}</p>)}
        </div>
      )}
      <span className="sr-only" aria-live="polite">
        {at !== null && `${t.weapon.atDistance(distances[at]!)} ${ranked.map((s) => `${s.name} ${format(s.values[at]!)}`).join(', ')}`}
      </span>
    </div>
  )
}
