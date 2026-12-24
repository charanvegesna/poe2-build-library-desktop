import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bestBases, choices, gapFixes, guessAct, notesFor, totals, wantedStats, wearableUniques } from '../shared/advice.ts'
import { actPenalty, bestTier, canRoll, fromGuide, indexItems, ItemTextError, none, numbersOf, parseItem, resistsOf, tierLabel, wearLevel, writeItem, type ItemData } from '../shared/items.ts'
import { normalize } from '../shared/normalize.ts'
import type { Rich } from '../shared/types.ts'
import { load } from './fixtures.ts'

const ix = indexItems(JSON.parse(readFileSync(join(import.meta.dirname, '../data/items.json'), 'utf8')) as ItemData)
const copied = (...sections: string[]) => sections.join('\n--------\n')
const RARE_RING = copied('Item Class: Rings\nRarity: Rare\nGale Band\nPrismatic Ring', 'Requires: Level 45', 'Item Level: 79', '+8% to all Elemental Resistances (implicit)', '+143 to Evasion Rating\n+15% to Cold Resistance\n+12% to Chaos Resistance')
const EXTENDED_BOW = copied('Item Class: Bows\nRarity: Rare\nGrim Song\nRider Bow', 'Physical Damage: 36-61\nElemental Damage: 27-36 (fire), 9-13 (cold), 5-82 (lightning)\nCritical Hit Chance: 5.00%\nAttacks per Second: 1.20', 'Requires: Level 51, 103 (augmented) Dex', 'Item Level: 80',
  '{ Prefix Modifier "Shocking" (Tier: 4) — Damage, Elemental, Lightning, Attack }\nAdds 5(1-5) to 82(62-89) Lightning Damage\n{ Suffix Modifier "of Radiance" (Tier: 1) — Attack }\n+57(41-60) to Accuracy Rating\n15% increased Light Radius')

describe('reading copied items', () => {
  it('reads a rare ring, keeping implicit and other modifiers apart', () => {
    const p = parseItem(RARE_RING, ix)
    expect(p).toMatchObject({ name: 'Gale Band', rarity: 'rare', baseName: 'Prismatic Ring', level: 45 })
    expect(p.mods.map((m) => m.kind)).toEqual(['implicit', 'explicit', 'explicit', 'explicit'])
    expect(resistsOf(p.mods.map((m) => m.text)).value).toEqual({ fire: 8, cold: 23, lightning: 8, chaos: 12 })
  })
  it('reads extended copies and the damage printed on them', () => {
    const p = parseItem(EXTENDED_BOW.replace(/\n/g, '\r\n'), ix)
    expect(p.mods.map((m) => m.text)).toEqual(['Adds 5 to 82 Lightning Damage', '+57 to Accuracy Rating', '15% increased Light Radius'])
    expect(p.attributes.dex).toBe(103)
    expect(numbersOf(p).dps).toBeCloseTo((48.5 + 31.5 + 11 + 43.5) * 1.2)
  })
  it('reads thousands, runes, unmet requirements and states', () => {
    const p = parseItem(copied('Item Class: Crossbows\nRarity: Rare\nDrake Core\nSiege Crossbow', 'Quality: +29% (augmented)\nPhysical Damage: 414-1,043 (augmented)\nAttacks per Second: 2.07 (augmented)', 'Requires: Level 79, 89 (unmet) Str, 89 Dex', 'Sockets: S S', 'Item Level: 82', '36% increased Physical Damage (rune)', '+10% to Fire Resistance (crafted)', 'Corrupted'), ix)
    expect(numbersOf(p).phys).toBe(728.5)
    expect(p).toMatchObject({ attributes: { str: 89, dex: 89, int: 0 }, flags: ['Corrupted'], mods: [{ kind: 'rune' }, { kind: 'explicit', tags: ['crafted'], text: '+10% to Fire Resistance' }] })
  })
  it('finds the base of normal and magic items', () => {
    expect(parseItem(copied('Item Class: Helmets\nRarity: Normal\nSuperior Divine Crown', 'Quality: +9% (augmented)\nArmour: 174 (augmented)', 'Requires: Level 75, 67 Str, 67 Int', 'Item Level: 81'), ix).baseName).toBe('Divine Crown')
    expect(parseItem(copied('Item Class: Two Hand Maces\nRarity: Magic\nCrackling Temple Maul of the Brute', 'Physical Damage: 35-72', 'Item Level: 30', '+7 to Strength'), ix)).toMatchObject({ baseName: 'Temple Maul', mods: [{ text: '+7 to Strength' }] })
  })
  it('leaves flavour text out of a unique', () => {
    const p = parseItem(copied('Item Class: Belts\nRarity: Unique\nHeadhunter\nHeavy Belt', 'Requires: Level 50', 'Item Level: 82', '(20-30)% increased Stun Threshold (implicit)', '+50 to maximum Life\n+15 to Strength', '"A man\'s soul rules from a cavern of bone"\n- Lavianga'), ix)
    expect(p.mods).toHaveLength(3)
  })
  it('refuses anything else with an explanation', () => {
    for (const bad of ['', 'hello', 'Rarity:', '<script>alert(1)</script>']) expect(() => parseItem(bad, ix)).toThrow(ItemTextError)
    expect(() => parseItem('Item Class: Stackable Currency\nRarity: Currency\nExalted Orb', ix)).toThrow(/currency item/)
    expect(() => parseItem('Rarity: Normal\nNot A Real Thing', ix)).toThrow(/does not know/)
  })
  it('reads back items made by hand and works out their numbers', () => {
    const p = parseItem(writeItem({ rarity: 'Rare', name: 'My sword', base: 'Gothic Quarterstaff', level: 11, implicit: [], mods: ['Adds 9 to 19 Physical Damage', '50% increased Physical Damage', '10% increased Attack Speed'] }), ix)
    expect(numbersOf(p).dps).toBeCloseTo((21 + 14) * 1.5 * 1.3 * 1.1)
  })
})

describe('game rules', () => {
  const ring = ix.base('Ruby Ring')!, fire = ix.families(ring).find((f) => f.key.includes('|FireResistance|'))!
  it('needs 80% of a modifier’s level to wear it', () => {
    expect(fire.tiers.map(wearLevel)).toEqual([1, 9, 19, 28, 38, 48, 56, 65])
    expect(bestTier(fire, 47)?.text).toEqual(['+(26-30)% to Fire Resistance'])
    expect(bestTier(fire, 48)?.text).toEqual(['+(31-35)% to Fire Resistance'])
  })
  it('knows which modifiers fit which bases', () => {
    const speed = ix.data.mods.find((m) => m.id === 'MovementVelocity1')!
    expect(canRoll(speed, ix.base('Wrapped Sandals')!)).toBe(true)
    expect(canRoll(speed, ring)).toBe(false)
  })
  it('labels tiers the way Mobalytics does', () => {
    expect(ix.base('Gothic Quarterstaff')).toMatchObject({ level: 11, int: 9, dex: 18 })
    expect(tierLabel(ix, 'Adds 1 to 4 Physical Damage', ['LocalAddedPhysicalDamage1'])).toBe('P9')
    expect(tierLabel(ix, 'Adds 1 to 4 Physical Damage', [])).toBeNull()
  })
  it('guesses the act from the level', () => {
    expect([null, 1, 15, 16, 45, 64, 65, 100].map(guessAct)).toEqual([7, 1, 1, 2, 3, 6, 7, 7])
  })
  it('adds up resistances with penalty, caps and maximums', () => {
    expect(actPenalty(1)).toEqual(none())
    expect(actPenalty(4)).toEqual({ fire: -30, cold: -30, lightning: -30, chaos: 0 })
    const r = resistsOf(['+40% to Fire and Cold Resistances', '+(20-30)% to all Elemental Resistances', '+3% to Maximum Fire Resistance', '-7% to Chaos Resistance', '+10% to Cold Resistance while you have a Totem', 'Enemies have -5% to Fire Resistance'])
    expect(r).toMatchObject({ value: { fire: 60, cold: 60, lightning: 20, chaos: -7 }, notCounted: ['+10% to Cold Resistance while you have a Totem'] })
    const t = totals([r], 7, { fire: 90, cold: 0, lightning: 0, chaos: 0 })
    expect(t.fire).toEqual({ total: 90, cap: 78, shown: 78, missing: 0, over: 12 })
    expect(t.cold).toMatchObject({ total: 0, missing: 75 })
    expect(totals([resistsOf(['+40% to all Maximum Elemental Resistances'])], 1, none()).fire.cap).toBe(90)
  })
})

describe('advice', () => {
  const p = (text: string): Rich => ({ t: 'p', kids: [{ t: 'text', text }] })
  const build = normalize(load('druid')), stage = { ...build.stages[0], gearNotes: ['Stat Priority for Rares:', 'Weapons:', 'Melee Skills > Phys Dmg', 'Gloves', 'Get what you can. Attack speed > Life Leech > Res', 'Rest is just life', 'Jewels:', 'Crit on gloves'].map(p) }
  it('splits the author’s notes by slot', () => {
    expect(notesFor(stage.gearNotes, 'mainHand.set1').order).toEqual(['Melee Skills', 'Phys Dmg'])
    expect(notesFor(stage.gearNotes, 'gloves')).toEqual({ order: ['Attack speed', 'Life Leech', 'Res'], lines: ['Get what you can. Attack speed > Life Leech > Res', 'Rest is just life', 'Crit on gloves'] })
    expect(notesFor(stage.gearNotes, 'boots').lines).toEqual([])
  })
  it('recommends bases for the level, and the next better one', () => {
    const c = choices(ix, build, build.stages[0], 'mainHand.set1')
    expect(c.preferred?.type).toBe('Staff')
    const { now, next } = bestBases(ix, { key: 'Quarterstaff|', type: 'Quarterstaff', label: '' }, 12)
    expect(now[0].name).toBe('Gothic Quarterstaff')
    expect(next!.level).toBeGreaterThan(12)
    expect(now.every((b) => b.level <= 12 && !b.name.startsWith('Runeforged'))).toBe(true)
    expect(bestBases(ix, { key: 'Ring|', type: 'Ring', label: '' }, 10).next).toBeNull()
  })
  it('puts uniques from the guide first and never above your level', () => {
    const u = wearableUniques(ix, 'belt', 50, new Set(['headhunter']), null)
    expect(u[0]).toMatchObject({ inGuide: true, unique: { name: 'Headhunter' } })
    expect(u.every((x) => x.unique.level <= 50)).toBe(true)
  })
  it('ranks stats by the author’s order and marks what you already have', () => {
    const mine = parseItem(copied('Rarity: Rare\nMy mitts\nStocky Mitts', 'Item Level: 5', '6% increased Attack Speed'), ix)
    const w = wantedStats(ix, { ...build, stages: [stage] }, { ...stage, gear: [{ slot: 'gloves', label: 'Gloves', item: { ...stage.gear[0].item, name: 'Stocky Mitts', unique: false, mods: [], affixes: [] } }] }, 'gloves', 30, mine, none())
    expect(w.stats[0]).toMatchObject({ sources: ['notes'], have: '6% increased Attack Speed' })
    expect(w.stats[1].text).toMatch(/as Life$/)
    expect(w.stats.filter((s) => /Resistance/.test(s.text))).toHaveLength(3)
  })
  it('says where a missing resistance could come from', () => {
    const fixes = gapFixes(ix, [{ slot: 'leftRing', base: ix.base('Iron Ring'), mods: ['+10% to Fire Resistance'] }, { slot: 'boots', base: ix.base('Wrapped Sandals'), mods: [] }], 40, 'fire')
    expect(fixes).toMatchObject([{ slot: 'boots', now: 0, upTo: 30 }, { slot: 'leftRing', now: 10, upTo: 30 }])
  })
  it('counts a built-in resistance as well as a rolled one of the same kind', () => {
    const ring = { ...build.stages[0].gear[0].item, name: 'Sapphire Ring', unique: false, runes: [], mods: [{ text: '+31% to Cold Resistance', must: false, tags: [] }] }
    expect(resistsOf(fromGuide(ring, ix).mods.map((m) => m.text)).value.cold).toBe(51)
  })
  it('counts a guide’s unique with its lowest rolls', () => {
    const g = fromGuide({ ...build.stages[0].gear[0].item, name: 'Headhunter', unique: true, mods: [], runes: [] }, ix)
    expect(g.mods.map((m) => m.text)).toContain('+40 to maximum Life')
  })
})
