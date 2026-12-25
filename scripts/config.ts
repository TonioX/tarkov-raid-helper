export const API = 'https://json.tarkov.dev'
export const GAME_MODE = 'pve'
/** Site languages. `alt` is a second name, also used by the search. */
export const LANGS = [{ lang: 'fr', alt: 'en' }, { lang: 'en', alt: 'fr' }]
export const outputFor = (lang: string) => `public/data/quests.${lang}.json`
export const ARSENAL_OUTPUT = 'public/data/arsenal.json'
export const arsenalNamesFor = (lang: string) => `public/data/arsenal.${lang}.json`
export const gearOutputFor = (lang: string) => `public/data/gear.${lang}.json`

/** Meaning of the source's opaque variables, written by build-loyalty.ts. */
export const LOYALTY_FILE = 'scripts/loyalty.json'

/** Position of the compartments of rigs and backpacks, written by build-layouts.ts. */
export const LAYOUTS_FILE = 'scripts/grid-layouts.json'

/** Fewer quests than this means a broken source, not a game change. */
export const MIN_QUESTS = 300
/** The wiki reporting more removed quests than this means a broken page. */
export const MAX_RETIRED = 100
export const MIN_STATIONS = 20
export const MIN_WEAPONS = 100
export const MIN_GEAR = 150

/** Longer lists ("sell any item") are flagged as "any item" instead of listed. */
export const MAX_LISTED_ITEMS = 200

/** variant -> base: the variant is hidden when its base map is also concerned. */
export const MAP_VARIANTS: Record<string, string> = {
  'ground-zero-21': 'ground-zero',
  'ground-zero-tutorial': 'ground-zero',
  'night-factory': 'factory',
  'the-lab-dark': 'the-lab',
}

/** Present in the source's boss list, but met in every raid. */
export const ORDINARY_MOBS = new Set(['bear', 'usec', 'af'])

/** In-game order. Unknown traders are appended. */
export const TRADER_ORDER = [
  'prapor', 'therapist', 'fence', 'skier', 'peacekeeper', 'mechanic',
  'ragman', 'jaeger', 'ref', 'lightkeeper', 'btr-driver',
]
