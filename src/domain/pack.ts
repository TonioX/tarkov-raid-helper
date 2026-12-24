export type Size = [width: number, height: number]

export interface Placed<T> { item: T; x: number; y: number; size: Size }

/** Puts items in the first free place, turned if needed. Returns the content of each grid and what is left over. */
export function pack<T extends { size: Size }>(grids: Size[], items: T[]): { grids: Array<Placed<T>[]>; left: T[] } {
  const taken = grids.map(([w, h]) => Array.from({ length: h }, () => Array<boolean>(w).fill(false)))
  const out: Array<Placed<T>[]> = grids.map(() => [])
  const place = (item: T): boolean => {
    const [w, h] = item.size
    // A tight grid first: a magazine should not waste the only place where a medkit fits.
    const order = grids.map((g, i) => ({ i, area: g[0] * g[1] })).sort((a, b) => a.area - b.area)
    for (const { i } of order) {
      for (const size of w === h ? [[w, h] as Size] : [[w, h] as Size, [h, w] as Size]) {
        for (let y = 0; y + size[1] <= grids[i]![1]; y++) {
          for (let x = 0; x + size[0] <= grids[i]![0]; x++) {
            const cells = Array.from({ length: size[0] * size[1] }, (_, n) =>
              [y + Math.floor(n / size[0]), x + (n % size[0])] as const)
            if (cells.some(([r, c]) => taken[i]![r]![c])) continue
            for (const [r, c] of cells) taken[i]![r]![c] = true
            out[i]!.push({ item, x, y, size })
            return true
          }
        }
      }
    }
    return false
  }
  const left = items.filter((item) => !place(item))
  return { grids: out, left }
}
