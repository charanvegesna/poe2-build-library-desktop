/** A small, safe subset of the guide's rich text. Rendered by React, never as raw HTML. */
export type Rich =
  | { t: 'text'; text: string; bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean }
  | { t: 'br' }
  | { t: 'ref'; label: string; id: string; group: string; icon: string | null }
  | { t: 'link'; url: string; kids: Rich[] }
  | { t: 'p' | 'ul' | 'ol' | 'li' | 'quote'; kids: Rich[] }
  | { t: 'h'; level: number; kids: Rich[] }

export interface GemRef { slug: string; name: string; icon: string | null }
export interface Gem extends GemRef {
  level: number | null
  weaponSet: number | null
  supports: (GemRef & { type: string })[]
}
export interface PriorityGem extends GemRef { type: string; parent: string | null; note: string | null }

export interface Item {
  slug: string
  name: string
  icon: string | null
  itemClass: string | null
  unique: boolean
  mods: { text: string; must: boolean; tags: string[] }[]
  /** Affix ids, only used when the guide gives no readable modifier text. */
  affixes: string[]
  stats: { name: string; value: string }[]
  requirements: { name: string; value: string }[]
  runes: GemRef[]
  anointment: string | null
  tradeUrl: string | null
  /** Leaves no room for an off-hand item. */
  twoHanded: boolean
  /** States such as "Corrupted". */
  flags: string[]
}
export interface GearSlot { slot: string; label: string; item: Item }
export interface PriorityNode { id: string; name: string; type: string }
export interface Jewel {
  slug: string; name: string; icon: string | null; unique: boolean
  node: string | null; affixes: string[]; tradeUrl: string | null
}
export interface AtlasSection { key: string; label: string; nodes: string[] }

export interface Stage {
  id: string
  title: string
  description: Rich[]
  gems: Gem[]
  priorityGems: PriorityGem[]
  attributes: { str: number; dex: number; int: number } | null
  gemNotes: Rich[]
  gear: GearSlot[]
  gearPriority: { name: string; slot: string; icon: string | null; note: string | null }[]
  gearNotes: Rich[]
  tree: {
    main: string[]; set1: string[]; set2: string[]; set3: string[]; ascendancy: string[]
    attributeChoice: Record<string, string>
    priority: PriorityNode[]; ascendancyPriority: PriorityNode[]
  }
  treeNotes: Rich[]
  jewels: Jewel[]
  atlas: AtlasSection[]
  atlasNotes: Rich[]
  extra: TextSection[]
}

export type SectionKind = 'overview' | 'plays' | 'changelog' | 'strengths' | 'weaknesses' | 'other'
export interface TextSection { kind: SectionKind; title: string; body: Rich[] }
export interface Quest { slug: string; name: string; act: string; area: string; rewards: string[] }

export interface Build {
  docId: string
  url: string
  name: string
  author: { name: string; links: { label: string; url: string }[] }
  className: string | null
  ascendancy: string | null
  classIcon: string | null
  tags: string[]
  revision: number | null
  publishedAt: string | null
  updatedAt: string | null
  stages: Stage[]
  sections: TextSection[]
  quests: Quest[]
  questNotes: Rich[]
  videos: string[]
  pobCode: string | null
  lootFilter: string | null
  /** Parts of the guide that could not be read. */
  warnings: string[]
}

export interface BuildSummary {
  id: number; url: string; name: string; author: string
  className: string | null; ascendancy: string | null; classIcon: string | null
  updatedAt: string | null; lastCheckedAt: string; importedAt: string
  snapshotCount: number; hasUnseenChanges: boolean
  /** The game patch the guide is tagged with, such as "1.0 CoW". */
  patch: string | null
}
export interface SnapshotInfo { id: number; revision: number | null; updatedAt: string | null; capturedAt: string }

export type ChangeKind = 'added' | 'removed' | 'changed' | 'reordered'
export interface Change { kind: ChangeKind; label: string; detail?: string; nodeId?: string }
export interface ChangeGroup { area: string; stage: string | null; changes: Change[] }

/** Which item counts for a slot on the Resistances screen. */
export type Pick = 'mine' | 'guide' | 'try' | 'none'
export interface ResistSetup {
  picks: Record<string, Pick>; tries: Record<string, string>; passives: boolean; set: string
  extra: { fire: number; cold: number; lightning: number; chaos: number }
}
export interface Progress {
  stageId: string | null; level: number | null; done: string[]
  /** Your own items by slot, as the text the game copies. */
  gear?: Record<string, string>
  attributes?: { str: number | null; dex: number | null; int: number | null }
  /** 1 to 6, or 7 for the endgame. */
  act?: number
  resist?: ResistSetup
}
export interface ImportResult { id: number; status: 'created' | 'updated' | 'unchanged'; name: string }
