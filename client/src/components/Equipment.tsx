import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { readableAffix, slotLabel, titleize } from '../../../shared/normalize.ts'
import { baseSlot, tierLabel } from '../../../shared/items.ts'
import { keys } from '../../../shared/plan.ts'
import type { GearSlot, Item, Stage } from '../../../shared/types.ts'
import { api, type ItemFacts } from '../api.ts'
import { useBuild, useWiki } from '../ctx.tsx'
import { useItems } from '../items.ts'
import { Tick } from './bits.tsx'

/** The game's layout, drawn on a 568 x 536 board: left, top, width, height. */
const BOARD = [568, 536] as const
const PLACES: Record<string, readonly [number, number, number, number]> = {
  mainHand: [12, 8, 128, 256], helmet: [220, 0, 128, 128], offHand: [428, 8, 128, 256],
  extraRing: [148, 128, 64, 64], amulet: [356, 128, 64, 64], leftRing: [148, 200, 64, 64], body: [220, 136, 128, 192], rightRing: [356, 200, 64, 64],
  gloves: [84, 272, 128, 128], belt: [220, 336, 128, 64], boots: [356, 272, 128, 128],
  flask1: [0, 408, 64, 128], charm1: [72, 440, 64, 64], charm2: [144, 440, 64, 64], charm3: [216, 440, 64, 64],
  charm4: [288, 440, 64, 64], charm5: [360, 440, 64, 64], charm6: [432, 440, 64, 64], flask2: [504, 408, 64, 128],
}
const pct = (n: number, of: number) => `${(n / of) * 100}%`
const place = (p: readonly [number, number, number, number]) =>
  ({ left: pct(p[0], BOARD[0]), top: pct(p[1], BOARD[1]), width: pct(p[2], BOARD[0]), height: pct(p[3], BOARD[1]) })

/** The guide only says whether an item is unique. Flasks and charms can't be rare in the game. */
const rarity = (i: Item) => (i.unique ? 'unique' : i.itemClass === 'rune' ? 'normal' : /flask/.test(i.itemClass ?? '') ? 'magic' : 'rare')
const CLASS: Record<string, string> = { warstaff: 'Quarterstaff', utilityflask: 'Charm', lifeflask: 'Life flask', manaflask: 'Mana flask' }

/** Requirements and modifiers the guide leaves out. Without a connection the items simply show less. */
export function useItemFacts(wanted: string[]): Record<string, ItemFacts> {
  const names = [...new Set(wanted)].sort().join('|')
  const [facts, setFacts] = useState<Record<string, ItemFacts>>({})
  useEffect(() => {
    if (!names) return
    const stop = new AbortController()
    api.wikiItems(names, stop.signal).then((f) => setFacts((old) => ({ ...old, ...f })), () => {})
    return () => stop.abort()
  }, [names])
  return facts
}

/** "Minimum Physical Damage 18" and "Maximum Physical Damage 31" read better as one line. */
function statLines(stats: Item['stats']) {
  const max = new Map(stats.flatMap((s) => { const m = /^Maximum (.+ Damage)$/.exec(s.name); return m ? [[m[1], s.value]] : [] }))
  return stats.flatMap((s) => {
    if (s.name === 'Base Type Id') return []
    const damage = /^(Minimum|Maximum) (.+ Damage)$/.exec(s.name)
    if (!damage || !max.has(damage[2])) return [s]
    return damage[1] === 'Minimum' ? [{ name: damage[2], value: `${s.value}-${max.get(damage[2])}` }] : stats.some((o) => o.name === `Minimum ${damage[2]}`) ? [] : [s]
  })
}
export const itemClassName = (item: Item, facts?: ItemFacts) =>
  [item.unique && facts?.base, facts?.itemClass ?? (item.itemClass && (CLASS[item.itemClass] ?? titleize(item.itemClass)))].filter(Boolean).join(', ')

/** Everything known about an item, in the order the game shows it. */
export function ItemText({ item, facts }: { item: Item; facts?: ItemFacts }) {
  const requires = item.requirements.length ? item.requirements.map((r) => (r.name === 'Level' ? `Level ${r.value}` : `${r.value} ${r.name}`)) : facts?.requires ?? []
  const ix = useItems(), tier = (text: string) => { const t = ix && item.affixes.length ? tierLabel(ix, text, item.affixes) : null; return t && <small title={`${t[0] === 'P' ? 'Prefix' : 'Suffix'}, tier ${t.slice(1)}. Tier 1 is the best.`}> {t}</small> }
  const own = new Set(item.mods.map((m) => m.text))
  const implicit = (facts?.implicit ?? []).filter((t) => !own.has(t))
  const mods = item.mods.length ? item.mods
    : (item.unique && facts?.explicit.length ? facts.explicit : item.affixes.map(readableAffix)).map((text) => ({ text, must: false, tags: [] as string[] }))
  const stats = statLines(item.stats)
  const groups: ReactNode[] = [
    !!stats.length && stats.map((s) => <p key={s.name}>{s.name}{s.value && <>: <b>{s.value}</b></>}</p>),
    !!requires.length && <p>Requires: <strong>{requires.join(', ')}</strong></p>,
    !!implicit.length && implicit.map((t) => <p key={t} className="mod">{t}</p>),
    !!mods.length && mods.map((m, i) => <p key={i} className={m.must ? 'mod must' : 'mod'}>{m.text}{tier(m.text)}{m.must && <small> must have</small>}{!!m.tags.length && <small> {m.tags.join(', ')}</small>}</p>),
    (!!item.runes.length || item.anointment) && <>{item.runes.map((r, i) => <p key={i} className="rune">{r.name}</p>)}{item.anointment && <p>Anointed: <strong>{titleize(item.anointment.replace(/^anointment-/, ''))}</strong></p>}</>,
    !!item.flags.length && item.flags.map((f) => <p key={f} className="flag">{f}</p>),
  ]
  return <>{groups.map((g, i) => g && <div key={i} className="group">{g}</div>)}</>
}

function Tip({ id, item, facts, anchor }: { id: string; item: Item; facts?: ItemFacts; anchor: Element }) {
  const ref = useRef<HTMLDivElement>(null)
  // Runs on every render, because wiki details arriving late change the size.
  useLayoutEffect(() => {
    const tip = ref.current!, a = anchor.getBoundingClientRect(), t = tip.getBoundingClientRect(), gap = 6, edge = 8
    const maxX = innerWidth - edge - t.width, maxY = innerHeight - edge - t.height
    let x = a.right + gap, y = a.top
    if (x > maxX) x = a.left - gap - t.width
    if (x < edge) { x = Math.max(edge, Math.min(a.left, maxX)); y = a.bottom + gap > maxY ? a.top - gap - t.height : a.bottom + gap }
    tip.style.left = `${x}px`
    tip.style.top = `${Math.max(edge, Math.min(y, maxY))}px`
  })
  return (
    <div ref={ref} id={id} role="tooltip" className={`item-tip is-${rarity(item)}`}>
      <header><h4>{item.name}</h4><p>{itemClassName(item, facts)}</p></header>
      <ItemText item={item} facts={facts} />
    </div>
  )
}

const Scales = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M8 2v11.5M5 13.5h6M2.5 4h11M3.8 4 1.6 9h4.4zM12.2 4 10 9h4.4zM1.6 9a2.2 2.2 0 0 0 4.4 0M10 9a2.2 2.2 0 0 0 4.4 0" />
  </svg>
)

/** The number an item has in the author's priority list. Matching rings share one number. */
function rankOf(stage: Stage, g: GearSlot): number {
  const slot = g.label.split(' · ')[0], same = (p: { name: string }) => p.name === g.item.name
  const exact = stage.gearPriority.findIndex((p) => same(p) && p.slot === slot)
  return (exact >= 0 ? exact : stage.gearPriority.findIndex(same)) + 1
}

/** Slots wide enough to say what belongs there. */
const NAMED = new Set(['mainHand', 'offHand', 'helmet', 'body', 'gloves', 'boots', 'belt'])
interface BoardProps {
  stage: Stage; gear: GearSlot[]; facts: Record<string, ItemFacts>
  /** Shows your own gear: slots become buttons that choose what to look at. */
  pick?: { slot: string; onPick: (slot: string) => void }
}
export function EquipmentBoard({ stage, gear, facts, pick }: BoardProps) {
  const wiki = useWiki()
  const { progress } = useBuild()
  const tipId = useId()
  const [picked, setPicked] = useState({ stage: '', set: '' })
  const [tip, setTip] = useState<{ gear: GearSlot; anchor: Element } | null>(null)
  const hide = () => setTip(null)

  useEffect(hide, [stage.id, picked])
  useEffect(() => {
    if (!tip) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') hide() }
    window.addEventListener('keydown', key); window.addEventListener('scroll', hide, true)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('scroll', hide, true) }
  }, [tip])

  const inSet = (set: string) => gear.filter((g) => g.slot.endsWith(`.${set}`))
  const sets = ['set1', 'set2', ...([...gear, ...stage.gear].some((g) => g.slot.endsWith('.set3')) ? ['set3'] : [])]
  const set = pick?.slot.split('.')[1] ?? (picked.stage === stage.id ? picked.set : sets.find((s) => inSet(s).length) ?? 'set1')
  const at = (slot: string) => gear.find((g) => g.slot === slot || g.slot === `${slot}.${set}`)
  const twoHanded = at('mainHand')?.item.twoHanded ? at('mainHand') : undefined
  const others = gear.filter((g) => !(baseSlot(g.slot) in PLACES))

  const cell = (g: GearSlot, style?: React.CSSProperties) => {
    const { item } = g, rank = pick ? 0 : rankOf(stage, g), got = !pick && progress.done.includes(keys.gear(g.slot, item.slug))
    const show = (e: { currentTarget: Element }) => setTip({ gear: g, anchor: e.currentTarget.closest('.slot')! })
    return (
      <div key={g.slot} className={`slot is-${rarity(item)}${got ? ' got' : ''}${pick?.slot === g.slot ? ' picked' : ''}`} style={style} onPointerEnter={(e) => { if (e.pointerType !== 'touch') show(e) }} onPointerLeave={hide}>
        <button className="slot-item" aria-label={`${g.label}: ${item.name}`} aria-describedby={tip?.gear === g ? tipId : undefined} aria-pressed={pick && pick.slot === g.slot}
          onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) show(e) }} onBlur={hide} onClick={() => { hide(); if (pick) pick.onPick(g.slot); else wiki(item.name) }}><Art item={item} /></button>
        {!pick && <Tick id={keys.gear(g.slot, item.slug)} label={`Got ${item.name}`} />}
        {item.tradeUrl && <a className="slot-trade" href={item.tradeUrl} target="_blank" rel="noreferrer noopener" aria-label={`Find ${item.name} on the trade site`}><Scales /><span>Trade</span></a>}
        {rank > 0 && <span className="slot-rank" aria-label={`Priority ${rank}`}>{rank}</span>}
      </div>
    )
  }
  return (
    <div className="equipment">
      <div className="sets" role="group" aria-label="Weapon set">{sets.map((s) => <button key={s} aria-pressed={s === set} onClick={() => { setPicked({ stage: stage.id, set: s }); pick?.onPick(`mainHand.${s}`) }}>Set {s.slice(3)}</button>)}</div>
      <div className="board">
        {Object.entries(PLACES).map(([slot, p]) => {
          const g = at(slot)
          if (g) return cell(g, place(p))
          if (slot === 'extraRing' && !(pick && stage.gear.some((x) => x.slot === slot))) return null // only some builds have this slot
          if (pick && !(slot === 'offHand' && twoHanded)) {
            const key = /Hand$/.test(slot) ? `${slot}.${set}` : slot
            return <button key={slot} className={`slot empty add${pick.slot === key ? ' picked' : ''}`} style={place(p)} aria-pressed={pick.slot === key} aria-label={`${slotLabel(slot)}: empty`} title={slotLabel(slot)} onClick={() => pick.onPick(key)}>+{NAMED.has(slot) && <small>{slotLabel(slot)}</small>}</button>
          }
          return <div key={slot} className="slot empty" style={place(p)}>{slot === 'offHand' && twoHanded && <Art item={twoHanded.item} />}</div>
        })}
      </div>
      {!!others.length && <div className="others"><h4>{others.every((g) => g.slot.startsWith('chakra')) ? 'Chakras' : 'Other slots'}</h4><div>{others.map((g) => cell(g))}</div></div>}
      {tip && <Tip id={tipId} item={tip.gear.item} facts={facts[tip.gear.item.name]} anchor={tip.anchor} />}
    </div>
  )
}
/** Falls back to the name, so a slot never looks empty when its picture can't be loaded. */
function Art({ item }: { item: Item }) {
  const [bad, setBad] = useState<string | null>(null)
  if (!item.icon || bad === item.icon) return <span className="slot-name">{item.name}</span>
  return <img src={item.icon} alt="" referrerPolicy="no-referrer" draggable={false} onError={() => setBad(item.icon)} />
}
