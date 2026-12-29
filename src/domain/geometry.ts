import type { Spot } from './types.ts'

/** Opposite corners as [x, z] game coordinates, in any order. */
export type Bounds = [[number, number], [number, number]]

export interface FloorName { fr: string; en: string }

export interface Floor {
  name: FloorName
  /** SVG group id, or tile URL when the map has no SVG. */
  source: string
  /** Under the base level. */
  below?: true
  extents: Array<{ height: [number, number]; bounds?: Bounds[] }>
}

export interface MapGeometry {
  /** Relative to the site root. */
  svg?: string
  /** scaleX, marginX, scaleY, marginY */
  transform: [number, number, number, number]
  rotation: number
  bounds: Bounds
  maxZoom: number
  tileSize: number
  author?: string
  authorLink?: string
  base: { name: FloorName; source: string }
  floors: Floor[]
}

export const contains = ([a, b]: Bounds, x: number, z: number): boolean =>
  x >= Math.min(a[0], b[0]) && x <= Math.max(a[0], b[0])
  && z >= Math.min(a[1], b[1]) && z <= Math.max(a[1], b[1])

/** Same, allowing for a few meters past the edge. */
export const within = ([a, b]: Bounds, x: number, z: number, margin: number): boolean =>
  x >= Math.min(a[0], b[0]) - margin && x <= Math.max(a[0], b[0]) + margin
  && z >= Math.min(a[1], b[1]) - margin && z <= Math.max(a[1], b[1]) + margin

/** Index in `floors`, or -1 for the base level. */
export const floorOf = (map: MapGeometry, spot: Spot): number =>
  map.floors.findIndex((floor) => floor.extents.some((e) =>
    spot.y >= e.height[0] && spot.y < e.height[1]
    && (!e.bounds || e.bounds.some((b) => contains(b, spot.x, spot.z)))))

export function rotate(x: number, y: number, degrees: number): [number, number] {
  const angle = (degrees * Math.PI) / 180
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return [x * cos - y * sin, x * sin + y * cos]
}
