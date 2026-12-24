import type { Item } from './types.ts'

export type Range = [number, number]
export interface BaseItem {
  name: string; type: string; sub?: string; tags: string[]
  level: number; str: number; dex: number; int: number; implicit: string[]
  weapon?: { phys: Range; fire: Range; cold: Range; lightning: Range; chaos: Range; crit: number; speed: number }
  armour?: { armour: number; evasion: number; es: number; ward: number; block: number }
}
/** One tier of a modifier. `fits` is checked in order: the first tag the base has decides. */
export interface ModTier { id: string; type: 'Prefix' | 'Suffix'; text: string[]; level: number; group: string; fits: [string, 0 | 1][]; tags: string[] }
export interface UniqueItem { name: string; base: string; level: number; implicit: string[]; mods: string[] }
export interface Rune { level: number; slots: Record<string, string[]> }
export interface ItemData { bases: BaseItem[]; mods: ModTier[]; uniques: UniqueItem[]; runes: Record<string, Rune> }

/** All tiers of one modifier that can roll on a base, weakest first. */
export interface Family { key: string; type: 'Prefix' | 'Suffix'; text: string[]; tiers: ModTier[] }
export interface ItemIndex {
  data: ItemData
  base: (name: string, level?: number) => BaseItem | null
  unique: (name: string) => UniqueItem | null
  rune: (nameOrSlug: string) => { name: string; rune: Rune } | null
  families: (b: BaseItem) => Family[]
}

export const slugOf = (name: string) => name.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
/** "+(10-19) to maximum Life" and "+15 to maximum Life" both become "+# to maximum life". */
export const template = (text: string) => text.replace(/\(-?[\d.]+-+[\d.]+\)|\d+(?:\.\d+)?/g, '#').toLowerCase().trim()
const stem = (m: ModTier) => `${m.type}|${m.group}|${m.text.map(template).join('|')}`
export const canRoll = (m: ModTier, b: BaseItem) => m.fits.find(([tag]) => b.tags.includes(tag))?.[1] === 1

/** The character level needed to wear an item with this modifier: 80% of the modifier's own level. */
export const wearLevel = (m: ModTier) => Math.max(1, Math.floor(m.level * 0.8))
export const bestTier = (f: Family, level: number) => f.tiers.findLast((t) => wearLevel(t) <= level) ?? null
export const nextTier = (f: Family, level: number) => f.tiers.find((t) => wearLevel(t) > level) ?? null
/** Tier 1 is the strongest, as in the game. */
export const tierNumber = (f: Family, m: ModTier) => f.tiers.length - f.tiers.indexOf(m)

export function indexItems(data: ItemData): ItemIndex {
  const bases = new Map<string, BaseItem[]>()
  for (const b of data.bases) bases.set(b.name, [...(bases.get(b.name) ?? []), b])
  const uniques = new Map(data.uniques.map((u) => [u.name, u]))
  const runes = new Map(Object.entries(data.runes).map(([name, rune]) => [slugOf(name), { name, rune }]))
  const cache = new Map<string, Family[]>()
  return {
    data,
    // A few names belong to two bases. The strongest one within the item's own requirement is meant.
    base: (name, level) => { const all = bases.get(name) ?? []; return (level === undefined ? undefined : all.filter((b) => b.level <= level).sort((a, b) => b.level - a.level)[0]) ?? all[0] ?? null },
    unique: (name) => uniques.get(name) ?? null,
    rune: (name) => runes.get(slugOf(name)) ?? null,
    families: (b) => {
      const key = b.tags.join()
      let out = cache.get(key)
      if (!out) {
        const by = new Map<string, ModTier[]>()
        for (const m of data.mods) if (canRoll(m, b)) by.set(stem(m), [...(by.get(stem(m)) ?? []), m])
        out = [...by].map(([k, tiers]) => { tiers.sort((x, y) => x.level - y.level); return { key: k, type: tiers[0].type, text: tiers[0].text, tiers } })
        cache.set(key, out)
      }
      return out
    },
  }
}

/** "P9" or "S3" for a modifier on a guide's item. Guides name the exact tier by id, so that is used first. */
export function tierLabel(ix: ItemIndex, text: string, ids: string[]): string | null {
  const t = template(text)
  const m = ix.data.mods.find((x) => ids.includes(x.id) && x.text.some((l) => template(l) === t))
  if (!m) return null
  const own = new Set(m.fits.filter(([, ok]) => ok).map(([tag]) => tag))
  const tiers = ix.data.mods.filter((x) => stem(x) === stem(m) && x.fits.some(([tag, ok]) => ok && own.has(tag))).sort((a, b) => a.level - b.level)
  return `${m.type[0]}${tiers.length - tiers.indexOf(m)}`
}

// ---------- slots ----------
const ONE_HAND = ['One Hand Sword', 'One Hand Axe', 'One Hand Mace', 'Dagger', 'Claw', 'Flail', 'Spear', 'Sceptre', 'Wand']
const TWO_HAND = ['Two Hand Sword', 'Two Hand Axe', 'Two Hand Mace', 'Quarterstaff', 'Staff', 'Bow', 'Crossbow', 'Talisman', 'Trap']
export const SLOT_TYPES: Record<string, string[]> = {
  mainHand: [...ONE_HAND, ...TWO_HAND], offHand: ['Buckler', 'Targe', 'Crest Shield', 'Tower Shield', 'Focus', 'Quiver', ...ONE_HAND],
  helmet: ['Helmet'], body: ['Body Armour'], gloves: ['Gloves'], boots: ['Boots'], belt: ['Belt'], amulet: ['Amulet'],
  leftRing: ['Ring'], rightRing: ['Ring'], extraRing: ['Ring'], flask1: ['Flask'], flask2: ['Flask'],
  charm1: ['Charm'], charm2: ['Charm'], charm3: ['Charm'], charm4: ['Charm'], charm5: ['Charm'], charm6: ['Charm'],
}
export const baseSlot = (slot: string) => slot.split('.')[0]
export const isWeapon = (type: string) => ONE_HAND.includes(type) || TWO_HAND.includes(type)
/** Bows take a quiver and crossbows leave the other hand free, so neither blocks it. */
export const blocksOffHand = (b: BaseItem) => TWO_HAND.includes(b.type) && !['Bow', 'Crossbow', 'Trap'].includes(b.type)

// ---------- reading items ----------
export type ModKind = 'implicit' | 'explicit' | 'rune' | 'enchant'
export interface ItemMod { text: string; kind: ModKind; tags: string[] }
export interface ParsedItem {
  name: string; rarity: string; base: BaseItem | null; baseName: string
  level: number; attributes: { str: number; dex: number; int: number }
  mods: ItemMod[]; flags: string[]
  /** Values printed on a copied item. They already include its modifiers, runes and quality. */
  shown: Record<string, string>
}
export class ItemTextError extends Error {}

const GEAR = /^(Normal|Magic|Rare|Unique)$/i
const FLAGS = /^(Corrupted|Sanctified|Mirrored|Unidentified|Unmodifiable)$/i
const PROPERTY = /^(Quality(?: \([^)]*\))?|Armour|Evasion Rating|Energy Shield|Runic Ward|Ward|Block chance|Physical Damage|Elemental Damage|Fire Damage|Cold Damage|Lightning Damage|Chaos Damage|Critical Hit Chance|Attacks per Second|Reload Time|Weapon Range|Spirit|Charm Slots): (.+)$/i

/** Reads the text the game copies with Ctrl+C, with or without the extended modifier details. */
export function parseItem(source: string, ix: ItemIndex): ParsedItem {
  const text = source.replace(/\r/g, '').trim()
  const rarity = /^Rarity: (.+)$/m.exec(text)?.[1].trim()
  if (!rarity) throw new ItemTextError('That is not an item copied from the game. Hover over the item in Path of Exile 2 and press Ctrl+C. Only the English game text can be read.')
  if (!GEAR.test(rarity)) throw new ItemTextError(`That is a ${rarity.toLowerCase()} item. Only weapons, armour, jewellery, flasks and charms can be added.`)
  const sections = text.split(/\n-{4,}\n?/).map((s) => s.split('\n').map((l) => l.trim()).filter(Boolean)).filter((s) => s.length)
  const names = sections[0].filter((l) => !/^(Item Class|Rarity): /.test(l)).map((l) => l.replace(/^(Superior|Exceptional) /, ''))
  if (!names.length) throw new ItemTextError('The item’s name is missing from that text.')

  const shown: Record<string, string> = {}, flags: string[] = [], mods: ItemMod[] = []
  const attributes = { str: 0, dex: 0, int: 0 }
  let level = 0, sawItemLevel = false, body = false
  const requires = (s: string) => {
    level = Number(/Level:? (\d+)/i.exec(s)?.[1] ?? level)
    for (const m of s.matchAll(/(\d+)(?: \([a-z]+\))? (Str|Dex|Int)/gi)) attributes[m[2].toLowerCase() as 'str'] = Number(m[1])
  }
  const clean = (l: string) => l.replace(/\s+—\s+Unscalable Value$/, '').replace(/(\d)\(-?[\d.]+(?:-+[\d.]+)?\)/g, '$1').trim()
  const hasItemLevel = /^Item Level: /m.test(text)

  for (const section of sections.slice(1)) {
    if (section.some((l) => /^Requires:? /.test(l) || /^Requirements:/.test(l))) {
      for (const l of section) { requires(l); const old = /^(Str|Dex|Int): (\d+)/i.exec(l); if (old) attributes[old[1].toLowerCase() as 'str'] = Number(old[2]) }
      continue
    }
    if (section.some((l) => /^Item Level: /.test(l))) { sawItemLevel = true; continue }
    if (section.every((l) => FLAGS.test(l))) { flags.push(...section); continue }
    if (section.every((l) => /^(Sockets|Note|Limited to|Radius|Socketed):? /.test(l))) continue
    if (section.some((l) => PROPERTY.test(l))) { for (const l of section) { const p = PROPERTY.exec(l); if (p) shown[p[1].toLowerCase()] = p[2] } ; continue }
    if (hasItemLevel && !sawItemLevel) continue

    // Extended copies put a line such as { Prefix Modifier "Hale" (Tier: 9) — Life } above each modifier.
    if (section.some((l) => /^\{.*\}$/.test(l))) {
      let kind: ModKind = 'explicit', tags: string[] = []
      for (const l of section) {
        const head = /^\{\s*(.*?)\s*\}$/.exec(l)
        if (head) { kind = /implicit/i.test(head[1]) ? 'implicit' : /enchant/i.test(head[1]) ? 'enchant' : /rune|augment/i.test(head[1]) ? 'rune' : 'explicit'; tags = ['fractured', 'crafted', 'desecrated'].filter((t) => new RegExp(t, 'i').test(head[1])); continue }
        if (!/^\(.*\)$/.test(l)) mods.push({ text: clean(l), kind, tags })
      }
      body = true
      continue
    }
    const marked = section.map((l) => ({ l, m: /^(.*?)\s*\((implicit|rune|enchant|crafted|fractured|desecrated|augmented)\)$/.exec(l) }))
    if (marked.every(({ m }) => m && /implicit|rune|enchant/.test(m[2]))) { for (const { m } of marked) mods.push({ text: clean(m![1]), kind: m![2] as ModKind, tags: [] }); continue }
    if (section.every((l) => /^Grants Skill: /.test(l))) { for (const l of section) mods.push({ text: l, kind: 'implicit', tags: [] }); continue }
    // The first plain block holds the modifiers. Later ones are flavour or help text.
    if (body || /^normal$/i.test(rarity)) continue
    for (const { l, m } of marked) mods.push({ text: clean(m ? m[1] : l), kind: m && /implicit|rune|enchant/.test(m[2]) ? m[2] as ModKind : 'explicit', tags: m && /crafted|fractured|desecrated/.test(m[2]) ? [m[2]] : [] })
    body = true
  }

  const need = level || undefined
  let base = names.slice(0, 2).reverse().map((n) => ix.base(n, need)).find(Boolean) ?? null
  if (!base) {
    // Magic items carry their modifiers in the name: "Crackling Temple Maul of the Brute".
    const found = ix.data.bases.filter((b) => ` ${names[0]} `.includes(` ${b.name} `)).sort((a, b) => b.name.length - a.name.length)[0]
    base = found ? ix.base(found.name, need) : null
  }
  const unique = /^unique$/i.test(rarity) ? ix.unique(names[0]) : null
  base ??= unique ? ix.base(unique.base) : null
  if (!base && !names[1]) throw new ItemTextError(`The app does not know an item called "${names[0]}".`)
  return { name: names[0], rarity: rarity.toLowerCase(), base, baseName: base?.name ?? names[1] ?? names[0], level: Math.max(level, unique?.level ?? 0, level ? 0 : base?.level ?? 1), attributes, mods, flags, shown }
}

/** Writes an item in the game's own format, so items made by hand are stored and read the same way. */
export function writeItem(i: { rarity: string; name: string; base: string; level: number; implicit: string[]; mods: string[] }): string {
  return [
    [`Rarity: ${i.rarity}`, i.name, ...(i.name === i.base ? [] : [i.base])], [`Requires: Level ${i.level}`], ['Item Level: 0'],
    i.implicit.map((l) => `${l} (implicit)`), i.mods,
  ].filter((s) => s.length).map((s) => s.join('\n')).join('\n--------\n')
}
/** The lowest value of every range: "+(20-30)% to Fire Resistance" becomes "+20% to Fire Resistance". */
export const lowest = (text: string) => text.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, (_, a, b) => String(Math.abs(Number(a)) <= Math.abs(Number(b)) ? a : b))

const RUNE_SLOTS = (b: BaseItem): string[] => {
  const t = b.type.toLowerCase(), shield = ['targe', 'buckler', 'crest shield', 'tower shield'].includes(t)
  return [t, ...(/sword/.test(t) ? ['sword'] : []), ...(shield ? ['shield'] : []), ...(['wand', 'staff', 'focus'].includes(t) ? ['caster'] : []), isWeapon(b.type) ? 'weapon' : 'armour']
}
export function runeText(ix: ItemIndex, rune: string, b: BaseItem | null): string[] {
  const r = b && ix.rune(rune)
  return r ? RUNE_SLOTS(b).map((s) => r.rune.slots[s]).find(Boolean) ?? [] : []
}
/** A guide's item in the same shape as your own. Uniques without values count with their lowest rolls. */
export function fromGuide(item: Item, ix: ItemIndex): ParsedItem {
  const unique = item.unique ? ix.unique(item.name) : null, base = ix.base(unique?.base ?? item.name)
  // Guides list only rolled modifiers. A Sapphire Ring with a rolled "+31% to Cold Resistance" has its built-in cold resistance as well.
  const implicit = (unique?.implicit ?? base?.implicit ?? []).map(lowest)
  return {
    name: item.name, rarity: item.unique ? 'unique' : 'rare', base, baseName: base?.name ?? item.name,
    level: Number(item.requirements.find((r) => r.name === 'Level')?.value) || Math.max(unique?.level ?? 0, base?.level ?? 1),
    attributes: { str: base?.str ?? 0, dex: base?.dex ?? 0, int: base?.int ?? 0 }, flags: item.flags, shown: {},
    mods: [
      ...implicit.map((text): ItemMod => ({ text, kind: 'implicit', tags: [] })),
      ...(item.mods.length ? item.mods.map((m): ItemMod => ({ text: m.text, kind: 'explicit', tags: m.tags })) : (unique?.mods ?? []).map((t): ItemMod => ({ text: lowest(t), kind: 'explicit', tags: [] }))),
      ...item.runes.flatMap((r) => runeText(ix, r.slug, base)).map((text): ItemMod => ({ text, kind: 'rune', tags: [] })),
    ],
  }
}
/** For the hover box, which draws the guide's item type. */
export function toItem(p: ParsedItem, icon: string | null): Item {
  const label: Record<string, string> = { rune: 'rune', implicit: 'implicit', enchant: 'enchant' }
  return {
    slug: slugOf(p.name), name: p.name, icon, itemClass: p.base ? (p.base.type === 'Flask' ? 'lifeflask' : p.base.type === 'Charm' ? 'utilityflask' : slugOf(p.base.type)) : null,
    unique: p.rarity === 'unique', mods: p.mods.map((m) => ({ text: m.text, must: false, tags: [...(label[m.kind] ? [label[m.kind]] : []), ...m.tags] })), affixes: [],
    stats: Object.entries(p.shown).map(([k, v]) => ({ name: k.replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(' Per ', ' per '), value: v.replace(/ \(augmented\)/g, '') })),
    requirements: [...(p.level > 1 ? [{ name: 'Level', value: String(p.level) }] : []), ...(['str', 'dex', 'int'] as const).filter((a) => p.attributes[a]).map((a) => ({ name: a[0].toUpperCase() + a.slice(1), value: String(p.attributes[a]) }))],
    runes: [], anointment: null, tradeUrl: null, twoHanded: !!p.base && blocksOffHand(p.base), flags: p.flags,
  }
}

// ---------- numbers ----------
export interface Numbers { dps: number; phys: number; elemental: number; chaos: number; speed: number; armour: number; evasion: number; es: number }
const avg = (r: Range) => (r[0] + r[1]) / 2
export const baseNumbers = (b: BaseItem): Numbers => {
  const w = b.weapon, phys = w ? avg(w.phys) : 0, elemental = w ? avg(w.fire) + avg(w.cold) + avg(w.lightning) : 0, chaos = w ? avg(w.chaos) : 0
  return { phys, elemental, chaos, speed: w?.speed ?? 0, dps: (phys + elemental + chaos) * (w?.speed ?? 0), armour: b.armour?.armour ?? 0, evasion: b.armour?.evasion ?? 0, es: b.armour?.es ?? 0 }
}
const DEFENCE: Record<string, ('armour' | 'evasion' | 'es')[]> = {
  armour: ['armour'], 'evasion rating': ['evasion'], evasion: ['evasion'], 'energy shield': ['es'], 'maximum energy shield': ['es'],
  'armour and evasion': ['armour', 'evasion'], 'armour and energy shield': ['armour', 'es'], 'evasion and energy shield': ['evasion', 'es'], 'armour, evasion and energy shield': ['armour', 'evasion', 'es'],
}
/** What an item really has: the values printed on it, or worked out from the base and its modifiers. */
export function numbersOf(p: ParsedItem): Numbers {
  const n: Numbers = p.base ? baseNumbers(p.base) : { dps: 0, phys: 0, elemental: 0, chaos: 0, speed: 0, armour: 0, evasion: 0, es: 0 }
  const read = (k: string) => Number(/[\d,.]+/.exec(p.shown[k] ?? '')?.[0].replace(/,/g, '') ?? NaN)
  const damage = (k: string) => [...(p.shown[k] ?? '').replace(/,(?=\d{3})/g, '').matchAll(/(\d+)-(\d+)/g)].reduce((s, m) => s + (Number(m[1]) + Number(m[2])) / 2, 0)
  if (Object.keys(p.shown).some((k) => !/^quality/.test(k))) {
    const speed = read('attacks per second') || n.speed
    const phys = damage('physical damage'), elemental = ['elemental', 'fire', 'cold', 'lightning'].reduce((s, k) => s + damage(`${k} damage`), 0), chaos = damage('chaos damage')
    return { phys, elemental, chaos, speed, dps: (phys + elemental + chaos) * speed, armour: read('armour') || 0, evasion: read('evasion rating') || 0, es: read('energy shield') || 0 }
  }
  const more = { phys: 0, speed: 0, armour: 0, evasion: 0, es: 0 }
  for (const { text } of p.mods) {
    let m
    if (p.base?.weapon) {
      if ((m = /^Adds ([\d.]+) to ([\d.]+) (Physical|Fire|Cold|Lightning|Chaos) Damage$/i.exec(text))) n[/phys/i.test(m[3]) ? 'phys' : /chaos/i.test(m[3]) ? 'chaos' : 'elemental'] += (Number(m[1]) + Number(m[2])) / 2
      if ((m = /^([\d.]+)% increased Physical Damage$/i.exec(text))) more.phys += Number(m[1])
      if ((m = /^([\d.]+)% increased Attack Speed$/i.exec(text))) more.speed += Number(m[1])
    }
    if (p.base?.armour) {
      if ((m = /^\+([\d.]+) to (.+)$/i.exec(text))) for (const k of DEFENCE[m[2].toLowerCase()] ?? []) n[k] += Number(m[1])
      if ((m = /^([\d.]+)% increased (.+)$/i.exec(text))) for (const k of DEFENCE[m[2].toLowerCase()] ?? []) more[k] += Number(m[1])
    }
  }
  n.phys *= 1 + more.phys / 100; n.speed *= 1 + more.speed / 100
  for (const k of ['armour', 'evasion', 'es'] as const) n[k] = Math.round(n[k] * (1 + more[k] / 100))
  n.dps = (n.phys + n.elemental + n.chaos) * n.speed
  return n
}

// ---------- resistances ----------
export const ELEMENTS = ['fire', 'cold', 'lightning', 'chaos'] as const
export type Element = (typeof ELEMENTS)[number]
export type PerElement = Record<Element, number>
export const none = (): PerElement => ({ fire: 0, cold: 0, lightning: 0, chaos: 0 })
export const plus = (a: PerElement, b: PerElement): PerElement => ({ fire: a.fire + b.fire, cold: a.cold + b.cold, lightning: a.lightning + b.lightning, chaos: a.chaos + b.chaos })
export interface Resists { value: PerElement; max: PerElement; notCounted: string[] }

export function resistsOf(texts: string[]): Resists {
  const out: Resists = { value: none(), max: none(), notCounted: [] }
  for (const line of texts) {
    const m = /^([+-])([\d.]+)% to (.*?)\s*Resistances?$/i.exec(lowest(line).trim())
    if (m) {
      const maximum = /\bmaximum\b/i.test(m[3]), what = m[3].toLowerCase().replace(/\b(maximum|all)\b/g, '').trim()
      const which = what === '' ? [...ELEMENTS] : what === 'elemental' ? ['fire', 'cold', 'lightning'] as Element[] : what.split(/\s*(?:,|and|&)\s*/).filter(Boolean)
      if (which.every((w): w is Element => (ELEMENTS as readonly string[]).includes(w))) {
        for (const w of which) out[maximum ? 'max' : 'value'][w] += Number(m[2]) * (m[1] === '-' ? -1 : 1)
        continue
      }
    }
    if ((/resistance/i.test(line) && !/enem|penetrat|minion|companion|allies|totems|ignore|curse/i.test(line)) || /^Reflects /i.test(line)) out.notCounted.push(line)
  }
  return out
}
/** Elemental penalty by act; 7 stands for the endgame. Chaos resistance has none. */
export const actPenalty = (act: number): PerElement => { const p = 10 * (1 - Math.min(7, Math.max(1, act))); return { fire: p, cold: p, lightning: p, chaos: 0 } }
export const CAP = 75, HARD_CAP = 90
