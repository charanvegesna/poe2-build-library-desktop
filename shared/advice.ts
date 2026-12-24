import {
  baseNumbers, baseSlot, bestTier, ELEMENTS, fromGuide, nextTier, plus, resistsOf, SLOT_TYPES, template, wearLevel, none, actPenalty, CAP, HARD_CAP,
  type BaseItem, type Element, type Family, type ItemIndex, type ModTier, type ParsedItem, type PerElement, type Resists, type UniqueItem,
} from './items.ts'
import { richText } from './normalize.ts'
import { ACT_STARTS } from './plan.ts'
import type { Build, GearSlot, Rich, Stage } from './types.ts'

// ---------- what the guide uses ----------
export interface GuideGear { stage: Stage; gear: GearSlot[] }
/** The guide's items for a slot: from this stage, else the next one that lists any, else the one before. Rings look at both hands. */
export function guideGear(build: Build, stage: Stage, slot: string, want: (g: GearSlot) => boolean = () => true): GuideGear | null {
  const at = build.stages.findIndex((s) => s.id === stage.id), base = baseSlot(slot), set = slot.split('.')[1]
  const rings = /ring$/i.test(base)
  const order = [...build.stages.slice(at), ...build.stages.slice(0, at).reverse()]
  for (const exact of set ? [true, false] : [true]) for (const s of order) {
    const gear = s.gear.filter((g) => (rings ? /ring$/i.test(baseSlot(g.slot)) : baseSlot(g.slot) === base) && (!set || !exact || g.slot === slot) && want(g))
    if (gear.length) return { stage: s, gear }
  }
  return null
}
/** Everything a guide names anywhere, to mark uniques the author talks about. */
export function mentioned(build: Build): Set<string> {
  const out = new Set<string>()
  const walk = (nodes: Rich[]) => { for (const n of nodes) { if (n.t === 'ref') out.add(n.label.toLowerCase()); if ('kids' in n) walk(n.kids) } }
  for (const s of build.stages) { walk(s.gearNotes); walk(s.description); walk(s.gemNotes); for (const x of s.extra) walk(x.body); for (const g of s.gear) out.add(g.item.name.toLowerCase()); for (const p of s.gearPriority) out.add(p.name.toLowerCase()) }
  for (const t of build.sections) walk(t.body)
  return out
}

// ---------- recommendations ----------
export interface Choice { key: string; type: string; sub?: string; label: string }
const choiceOf = (b: BaseItem): Choice => ({ key: `${b.type}|${b.sub ?? ''}`, type: b.type, sub: b.sub, label: SLOT_TYPES.mainHand.includes(b.type) || !b.sub ? b.type : b.sub })
export const matches = (b: BaseItem, c: Choice) => b.type === c.type && (b.sub ?? '') === (c.sub ?? '')
export const runeforged = (b: BaseItem) => b.name.startsWith('Runeforged ')
/** How strong a plain base is: damage per second for weapons, total defences for armour. 0 when neither applies. */
export const baseScore = (b: BaseItem) => { const n = baseNumbers(b); return b.armour ? n.armour + n.evasion + n.es : b.weapon ? n.dps : 0 }

/** Kinds of item a slot can hold, with the guide's kind first. */
export function choices(ix: ItemIndex, build: Build, stage: Stage, slot: string): { all: Choice[]; preferred: Choice | null; from: Stage | null } {
  const types = SLOT_TYPES[baseSlot(slot)] ?? []
  const all = new Map<string, Choice>()
  for (const b of ix.data.bases) if (types.includes(b.type) && (b.sub || !b.armour || !['Helmet', 'Body Armour', 'Gloves', 'Boots'].includes(b.type))) all.set(choiceOf(b).key, choiceOf(b))
  const usable = (g: GearSlot) => { const b = fromGuide(g.item, ix).base; return !!b && types.includes(b.type) }
  const guide = guideGear(build, stage, slot, usable)
  const base = guide && fromGuide(guide.gear[0].item, ix).base
  const flask = /^flask([12])$/.exec(slot)?.[1]
  const preferred = (base && all.get(choiceOf(base).key)) ?? (flask ? all.get(`Flask|${flask === '1' ? 'Life' : 'Mana'}`) : undefined) ?? null
  const rank = (c: Choice) => (c.key === preferred?.key ? -1 : types.indexOf(c.type))
  return { all: [...all.values()].sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label)), preferred, from: base ? guide!.stage : null }
}

export function bestBases(ix: ItemIndex, choice: Choice, level: number, withRuneforged = false): { now: BaseItem[]; next: BaseItem | null } {
  const all = ix.data.bases.filter((b) => matches(b, choice) && (withRuneforged || !runeforged(b)))
    .filter((b, i, l) => l.findIndex((x) => x.name === b.name && x.level === b.level) === i)
  const order = (a: BaseItem, b: BaseItem) => baseScore(b) - baseScore(a) || b.level - a.level
  const now = all.filter((b) => b.level <= level).sort(order)
  const best = now[0] ? baseScore(now[0]) : 0
  // Rings, amulets and belts differ by their implicit, so none of them counts as the better base.
  const next = all.filter((b) => b.level > level && baseScore(b) > best).sort((a, b) => a.level - b.level || order(a, b))[0] ?? null
  return { now, next }
}
export interface UniqueChoice { unique: UniqueItem; base: BaseItem; inGuide: boolean }
export function wearableUniques(ix: ItemIndex, slot: string, level: number, named: Set<string>, choice: Choice | null): UniqueChoice[] {
  const types = SLOT_TYPES[baseSlot(slot)] ?? []
  const weapon = /Hand$/.test(baseSlot(slot))
  return ix.data.uniques.flatMap((u): UniqueChoice[] => {
    const base = ix.base(u.base)
    if (!base || !types.includes(base.type) || u.level > level) return []
    const inGuide = named.has(u.name.toLowerCase())
    if (weapon && !inGuide && choice && base.type !== choice.type) return []
    if (base.type === 'Flask' && choice && base.sub !== choice.sub) return []
    return [{ unique: u, base, inGuide }]
  }).sort((a, b) => Number(b.inGuide) - Number(a.inGuide) || b.unique.level - a.unique.level || a.unique.name.localeCompare(b.unique.name))
}

// ---------- the author's words ----------
const SLOT_WORDS: [RegExp, string[]][] = [
  [/\b(weapons?|swords?|quarter?staff|staff|stave|bows?|crossbow|maces?|axes?|spear|dagger|wand|sceptre|talisman|flail|claw)\b/i, ['mainHand']],
  [/\b(off-?hand|shield|buckler|focus|quiver|targe)\b/i, ['offHand']], [/\b(helmet|helm)s?\b/i, ['helmet']], [/\bgloves?\b/i, ['gloves']], [/\bboots?\b/i, ['boots']],
  [/\bbelts?\b/i, ['belt']], [/\bamulets?\b/i, ['amulet']], [/\brings?\b/i, ['leftRing', 'rightRing', 'extraRing']],
  [/\b(body( armou?r)?|chest)\b/i, ['body']],
]
const ARMOUR = ['helmet', 'body', 'gloves', 'boots']
const slotsIn = (line: string): string[] => SLOT_WORDS.flatMap(([re, s]) => (re.test(line) ? s : []))
const onlyNames = (line: string) =>
  !SLOT_WORDS.reduce((l, [re]) => l.replace(new RegExp(re.source, 'gi'), ''), line).replace(/\b(armou?r|jewell?ery|jewels?|options?|stats?|slots?|pieces?|and|the|for)\b|[^\p{L}]/giu, '')
export interface SlotNotes { lines: string[]; order: string[] }

/** Splits the author's equipment notes by slot, and picks out lines such as "Phys Dmg > Life > Resistances". */
export function notesFor(notes: Rich[], slot: string): SlotNotes {
  const out: SlotNotes = { lines: [], order: [] }, mine = baseSlot(slot)
  let about: string[] = [], priority = false
  for (const raw of richText(notes).split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const bare = line.replace(/^[^\p{L}\d+]+/u, ''), parts = line.split(/\s*(?:>|→)\s*/).filter(Boolean)
    const chain = parts.length > 1, named = slotsIn(bare)
    // "Rings:", "▸ Armour options" and a bare "Gloves" are headings. A short sentence such as "Rest is just resistances" is not.
    const title = !chain && bare.length <= 45 && (/:$/.test(bare) || /^[▸►•]/.test(line) || onlyNames(bare))
    if (title && !/^stat priority/i.test(bare)) {
      const armour = /^armou?r\b/i.test(bare) && !named.length
      // "Jewels:" or "Important Gear Tips:" end the part about the slot above.
      about = named.length ? named : armour ? ARMOUR : []
      priority = false
      continue
    }
    const here = about.length ? about : named
    if (!here.includes(mine)) continue
    out.lines.push(line)
    if (chain && !priority) {
      out.order = [parts[0].split(/[.!?:]\s+/).at(-1)!, ...parts.slice(1)].map((p) => p.replace(/[.\s]+$/, '')).filter(Boolean)
      priority = true
    }
  }
  return out
}

/** Shorthand in guides, and the modifiers it stands for. */
const WORDS: [RegExp, RegExp][] = [
  [/melee(?!.*(dmg|damage))/i, /to level of all (melee|attack) skills/], [/level.*skill|skill.*level/i, /to level of all .*skills/],
  [/life leech/i, /leech.* as life/], [/leech/i, /leech/],
  [/phys/i, /^(?!.*(spell|taken|extra|reduc|leech|minion|break)).*physical damage/],
  [/crit\w* ?(chance|hit)/i, /^(?!.*spell).*critical hit chance/], [/crit\w* ?(dmg|damage|multi|bonus)/i, /critical damage bonus/],
  [/cast speed/i, /cast speed/], [/att?ack speed/i, /attack speed/], [/spell (dmg|damage)/i, /increased spell damage/], [/move|movespeed/i, /movement speed/],
  [/\blightning (or|and|\/) cold\b.*(dmg|damage)|\blightning\b.*(dmg|damage)/i, /adds .*lightning damage/], [/\bcold\b.*(dmg|damage)/i, /adds .*cold damage/], [/\bfire\b.*(dmg|damage)/i, /adds .*fire damage/],
  [/elemental (dmg|damage)|elemental stat/i, /increased elemental damage|adds .*(fire|cold|lightning) damage/],
  [/\bres(ist\w*)?\b/i, /^\+#% to (fire|cold|lightning|all elemental) resistances?$/],
  [/\blife\b(?!.*(leech|recovery|regen))/i, /to maximum life$|increased maximum life/], [/\bmana\b(?!.*leech)/i, /to maximum mana$/], [/spirit/i, /spirit/],
  [/stats? ?\(|attribut|\b(str|dex|strength|dexterity|intelligence)\b/i, /^\+# to (strength|dexterity|intelligence|all attributes)$/],
  [/evasion|\bev\b/i, /evasion/], [/energy shield|\bes\b/i, /energy shield/], [/armou?r/i, /\barmour\b/], [/deflect/i, /deflect/], [/rarity/i, /rarity of items/], [/accuracy/i, /accuracy/],
]
/** Shown only when neither the guide's items nor its notes say anything about a slot. */
const GENERAL: Record<string, RegExp[]> = {
  boots: [/movement speed/, /to maximum life$/, /^\+#% to (fire|cold|lightning) resistance$/],
  armour: [/to maximum life$/, /^\+#% to (fire|cold|lightning) resistance$/],
  attack: [/increased physical damage$/, /adds .*physical damage$/, /attack speed/],
  spell: [/increased spell damage$/, /to level of all .*spell skills/, /cast speed/],
}

// ---------- stats to look for ----------
export type Source = 'must' | 'guide' | 'notes' | 'gap' | 'general'
export interface WantedStat {
  key: string; text: string; best: ModTier | null; next: ModTier | null; nextLevel: number | null
  tier: number | null; sources: Source[]; asks: string | null; have: string | null; score: number
}
export interface Wanted { slot: string; base: BaseItem | null; stats: WantedStat[]; notes: SlotNotes; from: Stage | null; uniques: string[] }

const textFor = (f: Family, t: ModTier | null) => (t ?? f.tiers[0]).text.join(' and ')
export function wantedStats(ix: ItemIndex, build: Build, stage: Stage, slot: string, level: number, mine: ParsedItem | null, missing: PerElement): Wanted {
  const known = choices(ix, build, stage, slot), notes = notesFor(stage.gearNotes, slot)
  const base = known.preferred ? bestBases(ix, known.preferred, level).now[0] ?? ix.data.bases.find((b) => matches(b, known.preferred!)) ?? null : mine?.base ?? null
  const found = guideGear(build, stage, slot, (g) => !g.item.unique && g.item.mods.length > 0)
  const later = found && build.stages.indexOf(found.stage) >= build.stages.findIndex((s) => s.id === stage.id)
  const guide = later ? found : null
  const here = guideGear(build, stage, slot)
  const families = base ? ix.families(base) : []
  const out = new Map<string, WantedStat>()
  const add = (key: string, make: () => Omit<WantedStat, 'sources' | 'score' | 'have'>, source: Source, score: number, asks: string | null = null) => {
    const old = out.get(key)
    if (old) { if (!old.sources.includes(source)) { old.sources.push(source); old.score += score / 4 } old.score = Math.max(old.score, score); old.asks ??= asks; return }
    const made = make(), wanted = template(made.text.split(' and ')[0])
    const own = mine?.mods.find((m) => m.kind === 'explicit' && (template(m.text) === wanted || template(m.text) === template(made.text)))
    out.set(key, { ...made, asks: made.asks ?? asks, sources: [source], score, have: own?.text ?? null })
  }
  const addFamily = (f: Family, source: Source, score: number, asks: string | null = null) => add(f.key, () => {
    const best = bestTier(f, level), next = nextTier(f, level)
    return { key: f.key, text: textFor(f, best), best, next, nextLevel: next && wearLevel(next), tier: best && f.tiers.length - f.tiers.indexOf(best), asks }
  }, source, score, asks)

  guide?.gear.forEach((g) => g.item.mods.forEach((m, i) => {
    const t = template(m.text), source: Source = m.must ? 'must' : 'guide', score = m.must ? 100 : (/chaos resistance/.test(t) ? 28 : 40) - i
    // Guides often write "Adds 1 to 4 Physical Damage" where jewellery says "… to Attacks".
    const same = [t, `${t} to attacks`, t.replace(/ to attacks$/, '')]
    const f = same.map((w) => families.find((x) => x.text.length === 1 && template(x.text[0]) === w)).find(Boolean) ?? families.find((x) => x.text.some((l) => template(l) === t))
    if (f) addFamily(f, source, score, m.text)
    // Runes, corruption and crafting add modifiers that can't roll normally.
    else add(`text:${t}`, () => ({ key: `text:${t}`, text: m.text, best: null, next: null, nextLevel: null, tier: null, asks: null }), source, score - 15)
  }))
  notes.order.forEach((part, i) => {
    for (const [word, stat] of WORDS) {
      if (!word.test(part)) continue
      families.filter((f) => f.text.length === 1 && stat.test(template(f.text[0]))).forEach((f, k) => addFamily(f, 'notes', 80 - i * 8 - k * 0.1))
      if (!/\bor\b|\/|,|and/i.test(part)) break
    }
  })
  if (!out.size && base) {
    const kind = base.type === 'Boots' ? 'boots' : ['Wand', 'Staff', 'Sceptre', 'Focus'].includes(base.type) ? 'spell' : base.weapon ? 'attack' : 'armour'
    if (!['Flask', 'Charm', 'Quiver'].includes(base.type)) GENERAL[kind].forEach((re, i) => families.filter((f) => f.text.length === 1 && re.test(template(f.text[0]))).forEach((f) => addFamily(f, 'general', 20 - i)))
  }
  for (const e of ELEMENTS) {
    if (missing[e] <= 0) continue
    const f = families.find((x) => x.text.length === 1 && template(x.text[0]) === `+#% to ${e} resistance`)
    if (f) addFamily(f, 'gap', (e === 'chaos' ? 10 : 65) + Math.min(20, missing[e] / 4))
  }
  return {
    slot, base, notes, from: guide && guide.stage.id !== stage.id ? guide.stage : null, stats: [...out.values()].sort((a, b) => b.score - a.score),
    uniques: [...new Set((here && here.stage.id === stage.id ? here.gear : []).filter((g) => g.item.unique).map((g) => g.item.name))],
  }
}

// ---------- resistances ----------
/** Used until you say where you are. */
export const guessAct = (level: number | null) => (level === null ? 7 : ACT_STARTS.findLastIndex((l) => level >= l) + 1)
export interface ResistTotal { total: number; cap: number; shown: number; missing: number; over: number }
export function totals(parts: Resists[], act: number, extra: PerElement): Record<Element, ResistTotal> {
  let value = plus(actPenalty(act), extra), max = none()
  for (const p of parts) { value = plus(value, p.value); max = plus(max, p.max) }
  return Object.fromEntries(ELEMENTS.map((e) => {
    const cap = Math.min(HARD_CAP, CAP + max[e]), total = value[e]
    return [e, { total, cap, shown: Math.min(cap, total), missing: Math.max(0, cap - total), over: Math.max(0, total - cap) }]
  })) as Record<Element, ResistTotal>
}
export interface GapFix { slot: string; element: Element; now: number; upTo: number; tier: ModTier }
/** Where a missing resistance could come from: the best roll you can wear on each slot. `mods` are the rolled ones already there. */
export function gapFixes(ix: ItemIndex, worn: { slot: string; base: BaseItem | null; mods: string[] }[], level: number, element: Element): GapFix[] {
  return worn.flatMap(({ slot, base, mods }): GapFix[] => {
    if (!base) return []
    const f = ix.families(base).find((x) => x.text.length === 1 && template(x.text[0]) === `+#% to ${element} resistance`), tier = f && bestTier(f, level)
    const upTo = Number(/(\d+)\)%/.exec(tier?.text[0] ?? '')?.[1] ?? 0), now = resistsOf(mods.filter((m) => f && template(m) === template(f.text[0]))).value[element]
    return tier && upTo > now ? [{ slot, element, now, upTo, tier }] : []
  }).sort((a, b) => (b.upTo - b.now) - (a.upTo - a.now))
}
