import type { Size } from './pack.ts'

export type Faction = 'Any' | 'BEAR' | 'USEC'
export type PrereqStatus = 'complete' | 'active' | 'failed'

export interface Trader { slug: string; name: string; image: string }
export interface GameMap {
  slug: string
  name: string
  /** Minutes. */
  duration: number
  /** New map: nobody has published its drawing yet. */
  undrawn?: true
  /** Bosses and guards worth knowing about, most likely first. */
  bosses: Array<{ name: string; chance: number; image: string; /** Not tied to any place we know of. */ roams?: true }>
  /** Empty until the map is drawn. */
  bossZones: BossZone[]
  /** Absent when it is open from the start. */
  access?: MapAccess
  /** Items needed to enter. */
  accessKeys: string[]
  /** Empty until the map is drawn. */
  exits: Exit[]
}

export interface ZoneBoss {
  name: string
  image: string
  /** To appear in this zone. */
  chance: number
  /** To appear on the map, when other zones share it. */
  total?: number
  /** Several separate groups may appear here. */
  groups?: number
  guards?: Array<{ name: string; min: number; max: number }>
  /** Minutes after the start of the raid. */
  delay?: number
  /** Appears when something happens: switch, alarm... With a delay, whichever comes first. */
  triggered?: true
  night?: true
  /** Present on one map at a time. */
  wanders?: true
}
/** Places where the same bosses may appear, most likely boss first. */
export interface BossZone {
  name?: string
  places: Array<[x: number, y: number, z: number]>
  bosses: ZoneBoss[]
}

/** Conditions of an extract, as told by the wiki. */
export type ExitNeed = 'flare' | 'signal' | 'coop' | 'vehicle' | 'climb' | 'noBackpack' | 'switch' | 'late'

export interface Exit {
  /** For a transit, the map it leads to. */
  name: string
  side: 'pmc' | 'scav' | 'shared' | 'transit'
  spot: Spot
  /** Paid or handed over to leave. */
  cost?: { item: string; count: number }
  /** All of them are needed. */
  keys?: string[]
  needs?: ExitNeed[]
  /** Closed in some raids. */
  uncertain?: true
  /** Absent from the wiki: removed from the game, or too recent. */
  unlisted?: true
}
export interface Item {
  name: string
  short: string
  icon: string
  wiki?: string
  quest?: true
  /** Cells taken in the inventory, fully built for a weapon. */
  size: Size
  /** Background color of the item in the game. */
  tint?: string
}

export interface Compare { value: number; op: string }

/** Where an objective happens, in game coordinates (y is the height). */
export interface Spot {
  map: string
  x: number
  y: number
  z: number
  outline?: Array<[x: number, z: number]>
}

export interface Objective {
  id: string
  type: string
  text: string
  optional?: true
  count?: number
  /** Empty when the objective is not tied to a map. */
  maps: string[]
  spots?: Spot[]
  /** Several items means "any of these". */
  items?: string[]
  /** The source accepts nearly every item in the game. */
  anyItem?: true
  foundInRaid?: true
  minDurability?: number
  maxDurability?: number
  dogTagLevel?: number
  /** Each entry is needed; inside an entry, any key works. */
  keys?: string[][]
  weapons?: string[]
  /** Alternatives; inside one, every part is needed. */
  mods?: string[][]
  wearing?: string[][]
  notWearing?: string[]
  buildParts?: string[]
  buildCategories?: string[]
  buildStats?: Array<Compare & { stat: string }>
  bodyParts?: string[]
  distance?: Compare
  hours?: [number, number]
}

export interface Rewards {
  xp: number
  standing: Array<{ trader: string; value: number }>
  items: Array<{ item: string; count: number }>
  offers: Array<{ trader: string; level: number; item: string }>
  crafts: string[]
  skills: Array<{ skill: string; level: number }>
  traders: string[]
}

export interface Quest {
  id: string
  slug: string
  name: string
  /** Name in the other language, for the search. */
  altName: string
  trader: string
  image?: string
  wiki?: string
  level: number
  faction: Faction
  kappa?: true
  restartable?: true
  maps: string[]
  requires: Array<{ quest: string; status: PrereqStatus[] }>
  traderReqs: Array<{ trader: string; kind: string; op: string; value: number }>
  /** Quests to complete first among those a trader gives at one loyalty level. */
  questCounts?: Array<{ trader: string; level: number; count: number; /** The quests that count, when the source lists them. */ among?: string[] }>
  /** The game checks an internal variable that could not be identified. */
  hiddenCondition?: true
  /** Conditions only known as a sentence, in English. */
  notes?: string[]
  /** Story step to reach first. Without `step`, the site cannot check it. */
  story?: { chapter: string; step?: string; text: string }
  /** Slug of the story chapter this stands for, with the steps at hand. */
  chapter?: string
  objectives: Objective[]
  /** Quests whose completion makes this one fail. */
  failedBy?: string[]
  fails: string[]
  rewards: Rewards
}

export interface StationLevel {
  /** Construction time, in seconds. */
  time: number
  /** Other stations to build first. */
  stations: Array<{ station: string; level: number }>
  traders: Quest['traderReqs']
  skills: Array<{ skill: string; level: number }>
  items: Array<{ item: string; count: number; foundInRaid?: true }>
}

/** Part of the hideout. `levels[0]` is level 1. */
export interface Station {
  slug: string
  name: string
  image: string
  levels: StationLevel[]
}

export type Ending = 'savior' | 'debtor' | 'survivor' | 'fallen'

/** One step of the story. */
export interface StoryStep extends Objective {
  /** The step this one details. A step with mandatory details is done when they are. */
  parent?: string
  /** Done by every player during the tutorial. */
  auto?: true
  /** What it unlocks: maps of the location screen, traders. */
  opens?: { maps: string[]; traders: string[] }
  /** Steps that necessarily come before, for the ones that unlock something. */
  before?: string[]
  /** Text only known in English. */
  foreign?: true
}
export interface StoryGroup {
  title?: string
  condition?: string
  /** Only for the players who made that choice. */
  branch?: true
  /** Endings it leads to. Absent: all of them. */
  endings?: Ending[]
  steps: StoryStep[]
}
export interface Chapter {
  slug: string
  name: string
  altName: string
  wiki: string
  /** How to start it. */
  start: string[]
  /** Chapters to finish first. */
  after: string[]
  groups: StoryGroup[]
}

export interface QuestRef { name: string; slug?: string }

/** How a map is reached when the story or a quest holds it back. */
export interface MapAccess {
  /** Story step that adds it to the location screen. */
  step?: { chapter: string; id: string }
  /** Quest that does. `slug` is absent when the site does not have it. */
  quest?: QuestRef
  /** What opens the transit, before that. */
  transitQuest?: QuestRef
  transitChapter?: string
  /** Never in the location screen. */
  transitOnly?: true
  /** Maps with a transit to this one. */
  from: string[]
}

export interface Dataset {
  meta: { gameMode: string; lang: string; sourceUpdatedAt: string | null; generatedAt: string }
  traders: Trader[]
  maps: GameMap[]
  items: Record<string, Item>
  /** `requires[].quest` holds slugs, sorted by trader then level then name. */
  quests: Quest[]
  /** Hideout stations, by name. */
  hideout: Station[]
  /** Story chapters, in order. */
  story: Chapter[]
}
