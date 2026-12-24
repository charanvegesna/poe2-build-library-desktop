/** Downloads item data from Path of Building (PoE2) and keeps what the app uses. Usage: npm run update-items */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BaseItem, ItemData, ModTier, Rune, UniqueItem } from '../shared/items.ts'

const base = 'https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev/src/Data'
const FILES = ['amulet', 'axe', 'belt', 'body', 'boots', 'bow', 'buckler', 'claw', 'crestshield', 'crossbow', 'dagger', 'flail', 'flask', 'focus', 'gloves',
  'helmet', 'mace', 'quarterstaff', 'quiver', 'ring', 'sceptre', 'spear', 'staff', 'sword', 'talisman', 'targe', 'towershield', 'traptool', 'wand']
const get = async (path: string) => {
  const res = await fetch(`${base}/${path}`)
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
  return res.text()
}

/** Reads the plain table literals these files consist of. List entries get number keys, starting at 1. */
type Lua = string | number | boolean | null | LuaTable
interface LuaTable { [key: string]: Lua }
function readLua(src: string, at = 0): [Lua, number] {
  const skip = () => { for (;;) { const m = /^(?:\s+|--\[\[[\s\S]*?\]\]|--[^\n]*)/.exec(src.slice(at, at + 4000)); if (!m) return; at += m[0].length } }
  const value = (): Lua => {
    skip()
    const c = src[at]
    if (c === '{') {
      at++
      const out: LuaTable = {}
      let n = 0
      for (;;) {
        skip()
        if (src[at] === '}') { at++; return out }
        if (src[at] === ',' || src[at] === ';') { at++; continue }
        const word = /^([A-Za-z_]\w*)\s*=(?!=)/.exec(src.slice(at, at + 200))
        if (word) { at += word[0].length; out[word[1]] = value(); continue }
        if (src[at] === '[' && src[at + 1] !== '[') { at++; const k = value(); skip(); at++; skip(); at++; out[String(k)] = value(); continue }
        out[++n] = value()
      }
    }
    if (c === '"' || c === "'") {
      let s = ''
      for (at++; src[at] !== c; at++) { if (src[at] === '\\') { at++; s += src[at] === 'n' ? '\n' : src[at] } else s += src[at] }
      at++
      return s
    }
    if (src.startsWith('[[', at)) { const end = src.indexOf(']]', at), s = src.slice(at + 2, end); at = end + 2; return s }
    const m = /^(true|false|nil|-?\d+(?:\.\d+)?(?:e-?\d+)?)/.exec(src.slice(at, at + 40))
    if (!m) throw new Error(`Unexpected text at ${at}: ${src.slice(at, at + 60)}`)
    at += m[0].length
    return m[1] === 'true' ? true : m[1] === 'false' ? false : m[1] === 'nil' ? null : Number(m[1])
  }
  return [value(), at]
}
const table = (v: Lua | undefined) => (v && typeof v === 'object' ? v : {}) as LuaTable
const list = (v: Lua | undefined) => { const t = table(v), out: Lua[] = []; for (let i = 1; i in t; i++) out.push(t[i]); return out }
const num = (v: Lua | undefined) => (typeof v === 'number' ? v : 0)
const lines = (v: Lua | undefined) => (typeof v === 'string' ? v.split('\n').filter(Boolean) : [])

// ---------- bases ----------
const bases: BaseItem[] = []
for (const src of await Promise.all(FILES.map((f) => get(`Bases/${f}.lua`)))) {
  for (const m of src.matchAll(/^itemBases\["[^"]+"\] = /gm)) {
    const b = table(readLua(src, m.index + m[0].length)[0])
    if (b.hidden || typeof b.name !== 'string' || typeof b.type !== 'string') continue
    const req = table(b.req), w = b.weapon && table(b.weapon), a = b.armour && table(b.armour)
    bases.push({
      name: b.name, type: b.type, ...(typeof b.subType === 'string' ? { sub: b.subType } : {}),
      tags: Object.keys(table(b.tags)).filter((t) => !/_basetype$|^genesis_/.test(t)),
      level: num(req.level) || 1, str: num(req.str), dex: num(req.dex), int: num(req.int), implicit: lines(b.implicit),
      ...(w ? { weapon: {
        phys: [num(w.PhysicalMin), num(w.PhysicalMax)], fire: [num(w.FireMin), num(w.FireMax)], cold: [num(w.ColdMin), num(w.ColdMax)],
        lightning: [num(w.LightningMin), num(w.LightningMax)], chaos: [num(w.ChaosMin), num(w.ChaosMax)], crit: num(w.CritChanceBase), speed: num(w.AttackRateBase),
      } } : {}),
      ...(a ? { armour: { armour: num(a.Armour), evasion: num(a.Evasion), es: num(a.EnergyShield), ward: num(a.Ward), block: num(a.BlockChance) } } : {}),
    })
  }
}
const byName = new Map(bases.map((b) => [b.name, b]))

// ---------- modifiers ----------
const [modSrc, runeSrc, uniqueSrc] = await Promise.all([get('ModItem.lua'), get('ModRunes.lua'), Promise.all(FILES.map((f) => get(`Uniques/${f}.lua`).catch(() => '')))])
const mods: ModTier[] = Object.entries(table(readLua(modSrc, modSrc.indexOf('return') + 6)[0])).flatMap(([id, v]) => {
  const m = table(v), weights = list(m.weightVal)
  if (m.type !== 'Prefix' && m.type !== 'Suffix') return []
  const fits = list(m.weightKey).map((k, i): [string, 0 | 1] => [String(k), num(weights[i]) > 0 ? 1 : 0])
  if (!fits.some(([, ok]) => ok)) return [] // can't roll on anything
  return [{ id, type: m.type, text: list(m).map(String), level: num(m.level), group: String(m.group), fits, tags: list(m.modTags).map(String) }]
})

// ---------- runes ----------
const runes: Record<string, Rune> = {}
for (const [name, slots] of Object.entries(table(readLua(runeSrc, runeSrc.indexOf('return') + 6)[0]))) {
  const all = Object.entries(table(slots)).map(([slot, v]) => ({ slot, level: num(table(v).levelReq), text: list(v).map(String) })).filter((s) => s.text.length)
  if (all.length) runes[name] = { level: Math.max(...all.map((s) => s.level)), slots: Object.fromEntries(all.map((s) => [s.slot, s.text])) }
}

// ---------- uniques ----------
const uniques: UniqueItem[] = uniqueSrc.flatMap((src) => [...src.matchAll(/\[\[\n?([\s\S]*?)\]\]/g)].flatMap((m) => {
  const all = m[1].trim().split('\n').map((l) => l.trim())
  const [name, baseName] = all, b = byName.get(baseName)
  if (!name || !b) return []
  const versions = all.filter((l) => /^(Version|Variant): /.test(l)), current = versions.findIndex((l) => /^Version: Current/.test(l)) + 1 || versions.length
  const level = Number(all.map((l) => /^(?:LevelReq|Requires Level):? ?(\d+)/.exec(l)?.[1]).find(Boolean) ?? 0)
  const at = all.findIndex((l) => /^Implicits: /.test(l)), implicits = at < 0 ? 0 : Number(all[at].slice(11))
  const text = all.slice(at < 0 ? 2 : at + 1).map((raw, i) => {
    const v = /\{(?:version|variant):([\d,]+)\}/.exec(raw)
    return { implicit: at >= 0 && i < implicits, on: !v || v[1].split(',').includes(String(current)), text: raw.replace(/\{[^{}]*\}/g, '').trim() }
  }).filter((l) => l.on && l.text && !/^(?:League|Source|Version|Variant|LevelReq|Requires|Sockets|Rune|Limited to|Radius|Selected|Has Alt|Quality|Implicits|Crafted|Upgrade|Item Level)\b.*:|^(?:Corrupted|Sanctified)$/.test(l.text))
  return [{ name, base: baseName, level: Math.max(level, b.level), implicit: text.filter((l) => l.implicit).map((l) => l.text), mods: text.filter((l) => !l.implicit).map((l) => l.text) }]
}))

if (bases.length < 1000 || mods.length < 1500 || uniques.length < 200 || Object.keys(runes).length < 100) throw new Error(`The downloaded data looks incomplete: ${bases.length} bases, ${mods.length} modifiers, ${uniques.length} uniques, ${Object.keys(runes).length} runes.`)
const data: ItemData = { bases, mods, uniques, runes }
const file = join(import.meta.dirname, '../data/items.json'), json = JSON.stringify(data)
writeFileSync(file, json)
console.log(`Saved ${bases.length} bases, ${mods.length} modifiers, ${uniques.length} uniques and ${Object.keys(runes).length} runes (${Math.round(json.length / 1024)} KB).`)
