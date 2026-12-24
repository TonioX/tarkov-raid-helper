/* Flight model of the game, as established by the Tarkov Gunsmith project:
   G1 drag, 0.01 s steps. Only the constants and formulas are shared with it. */

/** G1 drag coefficients: [Mach number, coefficient]. */
const G1: ReadonlyArray<readonly [number, number]> = [
  [0, .2629], [.05, .2558], [.1, .2487], [.15, .2413], [.2, .2344], [.25, .2278], [.3, .2214], [.35, .2155], [.4, .2104],
  [.45, .2061], [.5, .2032], [.55, .202], [.6, .2034], [.7, .2165], [.725, .223], [.75, .2313], [.775, .2417], [.8, .2546],
  [.825, .2706], [.85, .2901], [.875, .3136], [.9, .3415], [.925, .3734], [.95, .4084], [.975, .4448], [1, .4805],
  [1.025, .5136], [1.05, .5427], [1.075, .5677], [1.1, .5883], [1.125, .6053], [1.15, .6191], [1.2, .6393], [1.25, .6518],
  [1.3, .6589], [1.35, .6621], [1.4, .6625], [1.45, .6607], [1.5, .6573], [1.55, .6528], [1.6, .6474], [1.65, .6413],
  [1.7, .6347], [1.75, .628], [1.8, .621], [1.85, .6141], [1.9, .6072], [1.95, .6003], [2, .5934], [2.05, .5867], [2.1, .5804],
  [2.15, .5743], [2.2, .5685], [2.25, .563], [2.3, .5577], [2.35, .5527], [2.4, .5481], [2.45, .5438], [2.5, .5397], [2.6, .5325],
  [2.7, .5264], [2.8, .5211], [2.9, .5168], [3, .5133], [3.1, .5105], [3.2, .5084], [3.3, .5067], [3.4, .5054], [3.5, .504],
  [3.6, .503], [3.7, .5022], [3.8, .5016], [3.9, .501], [4, .5006], [4.2, .4998], [4.4, .4995], [4.6, .4992], [4.8, .499], [5, .4988],
]
const SOUND = 343
const STEP = 0.01
const DRAG = (1.2 * Math.PI / 8) * 0.0014223

/** The game indexes its table as if it were regular, although it is not above Mach 0.6: kept as is. */
function dragCoefficient(speed: number): number {
  const n = Math.floor(speed / SOUND / 0.05)
  if (n <= 0) return 0
  const last = G1.length - 1
  if (n > last) return G1[last]![1]
  const [m0, c0] = G1[n - 1]!
  const [m1, c1] = G1[n]!
  return ((c1 - c0) / ((m1 - m0) * SOUND)) * (speed - m0 * SOUND) + c0
}

/** Speed in m/s at each distance, which must be in increasing order. */
export function speedsAt(muzzle: number, coefficient: number, distances: number[]): number[] {
  const out: number[] = []
  let x = 0
  let v = muzzle
  for (let step = 0; step < 4000 && out.length < distances.length; step++) {
    const slowing = -dragCoefficient(v) * (DRAG / coefficient) * v * v
    const nextX = x + v * STEP + 5e-5 * slowing
    const nextV = Math.max(0, v + slowing * STEP)
    while (out.length < distances.length && distances[out.length]! <= nextX) {
      const share = nextX > x ? (distances[out.length]! - x) / (nextX - x) : 0
      out.push(v + (nextV - v) * share)
    }
    x = nextX
    v = nextV
  }
  while (out.length < distances.length) out.push(v)
  return out
}

/** Share of penetration and damage left at a given speed: half of it never goes away. */
export const powerLeft = (speed: number, muzzle: number): number =>
  0.5 + 0.5 * Math.min(1, Math.max(0, speed / muzzle))

/** Chance, from 0 to 1, of going through an armor class at some durability (in %). */
export function penetrationChance(penetration: number, armorClass: number, durability = 100): number {
  const resistance = (121 - 5000 / (45 + durability * 2)) * armorClass * 0.1
  if (penetration >= resistance) return Math.min(1, (100 + penetration / (0.9 * resistance - penetration)) / 100)
  if (penetration > resistance - 15) return (0.4 * (resistance - penetration - 15) ** 2) / 100
  return 0
}
