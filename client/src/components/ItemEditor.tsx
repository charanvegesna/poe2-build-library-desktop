import { useMemo, useState } from 'react'
import { slotLabel } from '../../../shared/normalize.ts'
import { baseSlot, bestTier, isWeapon, lowest, numbersOf, parseItem, SLOT_TYPES, toItem, writeItem, type ItemIndex, type Numbers, type ParsedItem } from '../../../shared/items.ts'
import { Dialog } from './bits.tsx'
import { ItemText } from './Equipment.tsx'

const round = (n: number) => (n >= 100 ? Math.round(n) : Math.round(n * 10) / 10)
export function describe(n: Numbers): string {
  if (n.dps) return `${round(n.dps)} DPS`
  return [n.armour && `${Math.round(n.armour)} armour`, n.evasion && `${Math.round(n.evasion)} evasion`, n.es && `${Math.round(n.es)} energy shield`].filter(Boolean).join(', ')
}
export const slotName = (slot: string) => { const [base, set] = slot.split('.'); return `${slotLabel(base)}${set ? `, set ${set.slice(3)}` : ''}` }

/** Reads the text, and explains in plain words why it can't be used for this slot. */
function check(text: string, slot: string, ix: ItemIndex): { item: ParsedItem | null; error: string } {
  try {
    const item = parseItem(text, ix), types = SLOT_TYPES[baseSlot(slot)]
    if (item.base && !types.includes(item.base.type)) return { item: null, error: `${item.name} is a ${item.base.type.toLowerCase()}, so it does not fit the ${slotLabel(baseSlot(slot)).toLowerCase()} slot.` }
    return { item, error: '' }
  } catch (e) { return { item: null, error: (e as Error).message } }
}

interface Props { ix: ItemIndex; slot: string; text: string; level: number; title: string; onSave: (text: string) => void; onClose: () => void }
export function ItemEditor({ ix, slot, text, level, title, onSave, onClose }: Props) {
  const [byHand, setByHand] = useState(false)
  return (
    <Dialog open onClose={onClose} className="editor" label={title}>
      <header className="row"><h2>{title}</h2><button className="plain" onClick={onClose} aria-label="Close">×</button></header>
      <div className="sets" role="group" aria-label="How to add the item"><button aria-pressed={!byHand} onClick={() => setByHand(false)}>Paste from the game</button><button aria-pressed={byHand} onClick={() => setByHand(true)}>Build it by hand</button></div>
      {byHand ? <ByHand ix={ix} slot={slot} start={check(text, slot, ix).item} level={level} onSave={onSave} /> : <Paste ix={ix} slot={slot} start={text} onSave={onSave} />}
    </Dialog>
  )
}
function Preview({ item }: { item: ParsedItem }) {
  const numbers = describe(numbersOf(item))
  return <article className={`item is-${item.rarity}`}><h3>{item.name}</h3>{item.baseName !== item.name && <p className="dim">{item.baseName}</p>}{numbers && <p><strong>{numbers}</strong></p>}<ItemText item={toItem(item, null)} /></article>
}
function Paste({ ix, slot, start, onSave }: { ix: ItemIndex; slot: string; start: string; onSave: (t: string) => void }) {
  const [text, setText] = useState(start)
  const { item, error } = useMemo(() => check(text, slot, ix), [text, slot, ix])
  return (
    <>
      <label htmlFor="item-text">Hover over the item in Path of Exile 2, press Ctrl+C, then paste here.</label>
      <textarea id="item-text" rows={7} data-start autoFocus spellCheck={false} maxLength={8000} value={text} onChange={(e) => setText(e.target.value)} />
      {text.trim() && error && <p className="bad" role="alert">{error}</p>}
      {item && <><Preview item={item} />{!item.base && <p className="dim">The app does not know the base “{item.baseName}”, so comparisons leave it out.</p>}</>}
      <div className="row end"><button className="primary" disabled={!item} onClick={() => onSave(text.trim())}>Save item</button></div>
    </>
  )
}

/** A modifier line with its numbers as inputs. */
function Line({ text, onChange, onRemove }: { text: string; onChange: (t: string) => void; onRemove?: () => void }) {
  const parts = text.split(/(\d+(?:\.\d+)?)/)
  return (
    <li><span>{parts.map((p, i) => (i % 2 ? <input key={i} type="number" min={0} step="any" value={p} aria-label={`Value ${(i + 1) / 2} of ${text}`} onChange={(e) => onChange(parts.map((x, k) => (k === i ? e.target.value || '0' : x)).join(''))} /> : p))}</span>
      {onRemove && <button className="plain" onClick={onRemove} aria-label={`Remove ${text}`}>×</button>}</li>
  )
}
function ByHand({ ix, slot, start, level, onSave }: { ix: ItemIndex; slot: string; start: ParsedItem | null; level: number; onSave: (t: string) => void }) {
  const types = SLOT_TYPES[baseSlot(slot)]
  const [name, setName] = useState(start ? (start.rarity === 'unique' ? start.name : start.baseName) : '')
  const lines = (kind: 'implicit' | 'other') => start?.mods.filter((m) => (m.kind === 'implicit') === (kind === 'implicit')).map((m) => m.text) ?? []
  const [implicit, setImplicit] = useState(() => lines('implicit')), [mods, setMods] = useState(() => lines('other')), [typed, setTyped] = useState('')
  const bases = useMemo(() => [...new Set(ix.data.bases.filter((b) => types.includes(b.type)).map((b) => b.name))].sort(), [ix, types])
  const uniques = useMemo(() => ix.data.uniques.filter((u) => types.includes(ix.base(u.base)?.type ?? '')).map((u) => u.name).sort(), [ix, types])
  const unique = uniques.includes(name) ? ix.unique(name) : null
  const base = unique ? ix.base(unique.base) : bases.includes(name) ? ix.base(name, level) ?? ix.base(name) : null
  const options = useMemo(() => new Map((base ? ix.families(base) : []).map((f) => [(bestTier(f, level) ?? f.tiers[0]).text.map(lowest).join(' / '), f] as const)), [base, ix, level])

  const choose = (v: string) => {
    setName(v)
    const u = uniques.includes(v) ? ix.unique(v) : null, b = u ?? (bases.includes(v) ? ix.base(v) : null)
    if (!b) return
    setImplicit(b.implicit.map(lowest)); setMods(u ? u.mods.map(lowest) : [])
  }
  const add = (v: string) => { const t = v.trim(); if (t) setMods((m) => [...m, ...t.split(' / ')]); setTyped('') }
  const text = base ? writeItem({ rarity: unique ? 'Unique' : mods.length > 2 ? 'Rare' : mods.length ? 'Magic' : 'Normal', name, base: base.name, level: unique?.level ?? base.level, implicit, mods }) : ''
  const { item, error } = useMemo(() => (text ? check(text, slot, ix) : { item: null, error: '' }), [text, slot, ix])
  const edit = (set: typeof setMods, i: number) => (t: string) => set((l) => l.map((x, k) => (k === i ? t : x)))
  return (
    <>
      <label htmlFor="item-base">Base type or unique</label>
      <input id="item-base" list="item-bases" value={name} placeholder="Start typing a name" autoFocus onChange={(e) => choose(e.target.value)} />
      <datalist id="item-bases">{bases.map((b) => <option key={b} value={b}>{ix.base(b)?.type}, level {ix.base(b)?.level}</option>)}{uniques.map((u) => <option key={u} value={u}>Unique, level {ix.unique(u)?.level}</option>)}</datalist>
      {name && !base && <p className="dim">Pick a name from the list.</p>}
      {base && <>
        <ul className="lines">{implicit.map((t, i) => <Line key={`i${i}`} text={t} onChange={edit(setImplicit, i)} />)}{mods.map((t, i) => <Line key={`m${i}`} text={t} onChange={edit(setMods, i)} onRemove={() => setMods((l) => l.filter((_, k) => k !== i))} />)}</ul>
        {!unique && <><label htmlFor="item-mod">Add a modifier</label>
          <div className="row"><input id="item-mod" list="item-mods" value={typed} placeholder="Search, for example fire resistance" onChange={(e) => (options.has(e.target.value) ? add(e.target.value) : setTyped(e.target.value))} onKeyDown={(e) => { if (e.key === 'Enter') add(typed) }} /><button onClick={() => add(typed)} disabled={!typed.trim()}>Add</button></div>
          <datalist id="item-mods">{[...options.keys()].map((o) => <option key={o} value={o} />)}</datalist></>}
        {isWeapon(base.type) && <p className="dim">Quality and runes are not worked in here. Paste the item from the game for exact damage.</p>}
        {item && <p><strong>{describe(numbersOf(item))}</strong></p>}
      </>}
      {error && <p className="bad" role="alert">{error}</p>}
      <div className="row end"><button className="primary" disabled={!item} onClick={() => onSave(text)}>Save item</button></div>
    </>
  )
}
