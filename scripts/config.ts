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

/** Both names the source has used for "so many quests completed among these". The second one lists them. */
export const QUEST_COUNT_TYPES = new Set(['globalVariable', 'questPool'])

/** Our corrections of the source, written by build-corrections.ts. */
export const CORRECTIONS_FILE = 'scripts/corrections.json'
/** TarkovTracker's public data: its own repository, then the last public copy (MIT). */
export const TRACKER_URLS = ['tarkovtracker-org/tarkov-data-overlay', 'miwidot/stammtisch-tracker-overlay']
  .map((repo) => `https://raw.githubusercontent.com/${repo}/main/dist/overlay.json`)

/** Story chapters, written by build-story.ts. */
export const STORY_FILE = 'scripts/story.json'
/** Their French texts, written by hand: no source has them. English sentence -> French. */
export const STORY_FR_FILE = 'scripts/story.fr.json'

/** Drawings of the maps and where they lie, written by build-maps.ts. */
export const GEOMETRY_FILE = 'src/data/map-geometry.json'

/** Every place seen so far for the quest items, kept by build-data.ts. */
export const PLACES_FILE = 'scripts/places.json'

/** What the wiki says of the extracts, written by build-exits.ts. */
export const EXITS_FILE = 'scripts/exits.json'
/** Fewer extracts than this on the wiki means the tables changed shape. */
export const MIN_EXITS = 80

/** Position of the compartments of rigs and backpacks, written by build-layouts.ts. */
export const LAYOUTS_FILE = 'scripts/grid-layouts.json'

/** Fewer quests than this means a broken source, not a game change. */
export const MIN_QUESTS = 300
/** The wiki reporting more removed quests than this means a broken page. */
export const MAX_RETIRED = 100
/** The wiki listing more quests unknown to the source than this means a broken page. */
export const MAX_ADDED = 60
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
