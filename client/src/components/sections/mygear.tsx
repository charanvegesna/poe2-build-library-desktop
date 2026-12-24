import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { baseScore, bestBases, choices, gapFixes, guessAct, guideGear, mentioned, runeforged, totals, wantedStats, wearableUniques, type Source, type Wanted } from '../../../../shared/advice.ts'
import { baseNumbers, baseSlot, ELEMENTS, fromGuide, isWeapon, lowest, none, numbersOf, resistsOf, template, toItem, writeItem, type BaseItem, type Element, type ItemIndex, type ParsedItem } from '../../../../shared/items.ts'
import { keys, stageForLevel } from '../../../../shared/plan.ts'
import type { GearSlot, Pick, ResistSetup } from '../../../../shared/types.ts'
import { api } from '../../api.ts'
import { useBuild } from '../../ctx.tsx'
import { EMPTY_SETUP, useMyGear, without } from '../../items.ts'
import { Icon, Term, Tick } from '../bits.tsx'
import { EquipmentBoard } from '../Equipment.tsx'
import { describe, ItemEditor, slotName } from '../ItemEditor.tsx'

const ATTRIBUTES = [['str', 'Strength'], ['dex', 'Dexterity'], ['int', 'Intelligence']] as const
const NAMES: Record<Element, string> = { fire: 'Fire', cold: 'Cold', lightning: 'Lightning', chaos: 'Chaos' }
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')
const NO_FACTS = {} // a copied item already says everything about itself
const Loading = () => <p className="dim">Loading item data…</p>

function LevelFields({ attributes }: { attributes?: boolean }) {
  const { detail: { build }, progress, update, setStage } = useBuild()
  const own = progress.attributes ?? { str: null, dex: null, int: null }
  const number = (v: string, max: number) => (v ? Math.min(max, Math.max(0, Math.round(Number(v)))) : null)
  return (
    <div className="row wrap fields">
      <label>My level<input id="my-level" type="number" min={1} max={100} value={progress.level ?? ''} onChange={(e) => {
        const level = number(e.target.value, 100) || null, to = level && stageForLevel(build, level)?.id
        update({ level, ...(to ? { stageId: to } : {}) })
        if (to) setStage(to)
      }} /></label>
      {attributes && ATTRIBUTES.map(([k, name]) => <label key={k}>{name} (optional)<input type="number" min={0} max={5000} value={own[k] ?? ''} onChange={(e) => update({ attributes: { ...own, [k]: number(e.target.value, 5000) } })} /></label>)}
    </div>
  )
}
/** Pictures come from the guide where it uses the same item, otherwise from the wiki. */
function useIcons(wanted: string[]) {
  const { detail: { build } } = useBuild()
  const [wiki, setWiki] = useState<Record<string, string>>({})
  const own = useMemo(() => new Map(build.stages.flatMap((s) => s.gear.map((g) => [g.item.name, g.item.icon] as const))), [build])
  const names = [...new Set(wanted)].filter((n) => !own.get(n)).sort().join('|')
  useEffect(() => {
    if (!names) return
    const stop = new AbortController()
    api.wikiIcons(names, stop.signal).then((f) => setWiki((old) => ({ ...old, ...f })), () => {})
    return () => stop.abort()
  }, [names])
  return { fromWiki: Object.keys(wiki).length > 0, icon: (name: string) => own.get(name) ?? wiki[name] ?? null }
}

// ---------- upgrades ----------
export function Upgrades() {
  const { stage, progress, update } = useBuild()
  const { ix, mine } = useMyGear()
  const [slot, setSlot] = useState('mainHand.set1'), [editing, setEditing] = useState(false)
  const { icon } = useIcons(Object.values(mine).map((p) => (p.rarity === 'unique' ? p.name : p.baseName)))
  if (!ix) return <Loading />
  const gear = Object.entries(mine).map(([s, p]): GearSlot => ({ slot: s, label: slotName(s), item: toItem(p, icon(p.rarity === 'unique' ? p.name : p.baseName)) }))
  return (
    <>
      <LevelFields attributes />
      <div className="mygear">
        <div><EquipmentBoard stage={stage} gear={gear} facts={NO_FACTS} pick={{ slot, onPick: setSlot }} /></div>
        <div className="advice" key={slot}>
          <h3>{slotName(slot)}</h3>
          <YouWear item={mine[slot]} onEdit={() => setEditing(true)} onRemove={() => update({ gear: without(progress.gear, slot) })} />
          {progress.level ? <Advice ix={ix} slot={slot} level={progress.level} mine={mine[slot] ?? null} /> : <p className="note">Enter your level above to see what you can wear.</p>}
        </div>
      </div>
      {editing && <ItemEditor ix={ix} slot={slot} text={progress.gear?.[slot] ?? ''} level={progress.level ?? 100} title={slotName(slot)} onClose={() => setEditing(false)} onSave={(t) => { update({ gear: { ...progress.gear, [slot]: t } }); setEditing(false) }} />}
    </>
  )
}
function YouWear({ item, onEdit, onRemove }: { item?: ParsedItem; onEdit: () => void; onRemove: () => void }) {
  if (!item) return <p><button className="primary" onClick={onEdit}>Add what you wear</button></p>
  const n = numbersOf(item), text = describe(n)
  return (
    <div className="note wear">
      <p><small>You wear</small><br /><strong className={item.rarity === 'unique' ? 'unique' : ''}>{item.name}</strong>{item.baseName !== item.name && <span className="dim">, {item.baseName}</span>}</p>
      {text && <p>{text}{n.dps ? ' (damage × attacks per second). Look for more than that.' : '. Look for more than that, or better modifiers.'}</p>}
      <div className="row"><button onClick={onEdit}>Change</button><button className="plain" onClick={onRemove}>Remove</button></div>
    </div>
  )
}
function Advice({ ix, slot, level, mine }: { ix: ItemIndex; slot: string; level: number; mine: ParsedItem | null }) {
  const { detail: { build }, stage, progress, update, go } = useBuild()
  const kinds = useMemo(() => choices(ix, build, stage, slot), [ix, build, stage, slot])
  const named = useMemo(() => mentioned(build), [build])
  const [picked, setPicked] = useState(''), [forged, setForged] = useState(false), [all, setAll] = useState(false), [allBases, setAllBases] = useState(false)
  const start = kinds.preferred ?? kinds.all.find((c) => mine?.base && c.type === mine.base.type && (c.sub ?? '') === (mine.base.sub ?? '')) ?? kinds.all[0]
  const choice = kinds.all.find((c) => c.key === picked) ?? start
  const { now, next } = useMemo(() => bestBases(ix, choice, level, forged), [ix, choice, level, forged])
  const uniques = useMemo(() => wearableUniques(ix, slot, level, named, choice), [ix, slot, level, named, choice])
  const guide = guideGear(build, stage, slot)
  // Without a "better" base, the one the guide uses goes first.
  const guideBases = new Set(guide?.gear.map((g) => fromGuide(g.item, ix).baseName))
  const scored = now.some((b) => baseScore(b) > 0)
  const sorted = scored ? now : [...now].sort((a, b) => Number(guideBases.has(b.name)) - Number(guideBases.has(a.name)))
  const bases = allBases ? sorted : sorted.slice(0, 5)
  const shownUniques = all ? uniques : uniques.slice(0, 5)
  const { icon, fromWiki } = useIcons([...bases.map((b) => b.name), ...shownUniques.map((u) => u.unique.name)])
  const setup = progress.resist ?? EMPTY_SETUP
  const consider = (text: string) => { update({ resist: { ...setup, picks: { ...setup.picks, [slot]: 'try' }, tries: { ...setup.tries, [slot]: text } } }); go('resists') }
  const Try = ({ lines, text }: { lines: string[]; text: string }) => (ELEMENTS.some((e) => resistsOf(lines).value[e]) ? <button className="plain" onClick={() => consider(text)}>Try in Resistances</button> : null)
  const own = progress.attributes
  const lacking = (b: BaseItem) => ATTRIBUTES.flatMap(([k, name]) => { const have = own?.[k]; return have !== null && have !== undefined && have < b[k] ? [`${b[k] - have} more ${name}`] : [] })
  const mineScore = mine?.base && mine.base.type === choice.type ? baseScore(mine.base) : 0
  const flask = /^(flask|charm)/.test(slot)
  return (
    <>
      <h4>From your guide</h4>
      {guide ? <ul className="plainlist recs">{guide.gear.map((g) => { const p = fromGuide(g.item, ix); return (
        <li key={g.slot}><Icon src={g.item.icon} size={34} /><span><Term name={g.item.name} className={g.item.unique ? 'unique' : ''} /><small>{guide.stage.id === stage.id ? g.label : `${g.label}, from ${guide.stage.title}`}{p.level > level ? <b className="later"> needs level {p.level}</b> : ''}</small></span></li>
      ) })}</ul> : <p className="dim">Your guide lists nothing for this slot.</p>}

      <div className="row wrap head"><h4>Bases you can wear now</h4>
        {kinds.all.length > 1 && <select aria-label="Kind of item" value={choice.key} onChange={(e) => setPicked(e.target.value)}>{kinds.all.map((c) => <option key={c.key} value={c.key}>{c.label}{c.key === kinds.preferred?.key ? ' (your guide’s kind)' : ''}</option>)}</select>}</div>
      {bases.length ? <ul className="plainlist recs">{bases.map((b) => { const more = mineScore ? Math.round((baseScore(b) / mineScore - 1) * 100) : 0, lack = lacking(b); return (
        <li key={b.name + b.level}><Icon src={icon(b.name)} size={34} /><span><Term name={b.name} />{guideBases.has(b.name) && <em className="tagged">in your guide</em>}
          <small>{[b.level > 1 ? `Level ${b.level}` : 'Any level', ...ATTRIBUTES.filter(([k]) => b[k]).map(([k]) => `${b[k]} ${k[0].toUpperCase()}${k.slice(1)}`)].join(', ')}{lack.length > 0 && <b className="later"> you need {lack.join(' and ')}</b>}</small>
          {b.implicit.map((t) => <small key={t} className="modline">{t}</small>)}</span>
          <span className="value">{describe(baseNumbers(b))}{!!mineScore && b.name !== mine!.baseName && more !== 0 && <small className={more > 0 ? 'good' : 'bad'}>{signed(more)}%</small>}{b.name === mine?.baseName && <small>yours</small>}<Try lines={b.implicit} text={writeItem({ rarity: 'Normal', name: b.name, base: b.name, level: b.level, implicit: b.implicit.map(lowest), mods: [] })} /></span></li>
      ) })}</ul> : <p className="dim">Nothing of this kind at your level.</p>}
      {sorted.length > 5 && <button onClick={() => setAllBases(!allBases)}>{allBases ? 'Show fewer' : `Show all ${sorted.length}`}</button>}
      {next && <p className="dim">Next better base: {next.name} at level {next.level}, {describe(baseNumbers(next))}.</p>}
      {scored && !!mineScore && <p className="dim">Percentages compare plain bases with your item’s plain base. A new item’s modifiers can matter more, so compare finished items by the total above.</p>}
      {!scored && !flask && <p className="dim">These differ by their built-in modifier, not by strength.</p>}
      {ix.data.bases.some((b) => runeforged(b) && b.type === choice.type) && <label className="tick"><input type="checkbox" checked={forged} onChange={(e) => setForged(e.target.checked)} /><span>Include runeforged bases, which are crafted rather than found</span></label>}

      <h4>Uniques you can wear now</h4>
      {uniques.length ? <ul className="plainlist recs">{shownUniques.map(({ unique: u, inGuide }) => (
        <li key={u.name}><Icon src={icon(u.name)} size={34} /><span><Term name={u.name} className="unique" />{inGuide && <em className="tagged">in your guide</em>}<small>{u.base}{u.level > 1 ? `, level ${u.level}` : ''}</small>{u.mods.slice(0, 3).map((t) => <small key={t} className="modline">{t}</small>)}</span>
          <span className="value"><Try lines={[...u.implicit, ...u.mods]} text={writeItem({ rarity: 'Unique', name: u.name, base: u.base, level: u.level, implicit: u.implicit.map(lowest), mods: u.mods.map(lowest) })} /></span></li>
      ))}</ul> : <p className="dim">None at your level.</p>}
      {uniques.length > 5 && <button onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${uniques.length}`}</button>}
      {fromWiki && <p className="dim">Pictures come from your guide and the PoE2 Wiki (CC BY-NC-SA 3.0).</p>}
    </>
  )
}

// ---------- resistances ----------
const RESIST_SLOTS = ['helmet', 'body', 'gloves', 'boots', 'belt', 'amulet', 'leftRing', 'rightRing', 'extraRing']
const ACTS = ['Act 1', 'Act 2', 'Act 3', 'Act 4', 'Act 5', 'Act 6', 'Endgame']
function useResists() {
  const { detail: { build }, stage, progress, tree } = useBuild()
  const { ix, mine, tries, guide, setup } = useMyGear()
  return useMemo(() => {
    const act = progress.act ?? guessAct(progress.level), from = { mine, guide, try: tries, none: {} } as Record<Pick, Record<string, ParsedItem>>
    const slots = [`mainHand.${setup.set}`, `offHand.${setup.set}`, ...RESIST_SLOTS].filter((s) => s !== 'extraRing' || mine[s] || guide[s])
    const rows = slots.map((slot) => {
      const pick: Pick = setup.picks[slot] ?? (mine[slot] ? 'mine' : 'none'), item = from[pick][slot] ?? null
      return { slot, pick, item, resists: resistsOf(item?.mods.map((m) => m.text) ?? []) }
    })
    const quests = build.quests.flatMap((q) => { const r = resistsOf(q.rewards); return ELEMENTS.some((e) => r.value[e] || r.max[e]) ? [{ quest: q, resists: r, on: progress.done.includes(keys.quest(q.slug)) }] : [] })
    const byId = new Map(tree?.nodes.map((n) => [n.id, n]))
    const weapon = setup.set === 'set1' ? stage.tree.set1 : setup.set === 'set2' ? stage.tree.set2 : stage.tree.set3
    const passives = resistsOf([...new Set([...stage.tree.main, ...weapon, ...stage.tree.ascendancy])].flatMap((id) => byId.get(id)?.stats ?? []))
    const parts = [...rows.map((r) => r.resists), ...quests.filter((q) => q.on).map((q) => q.resists), ...(setup.passives ? [passives] : [])]
    const total = totals(parts, act, setup.extra)
    return { ix, act, rows, quests, passives, total, mine, tries, guide, setup, notCounted: [...new Set(parts.flatMap((p) => p.notCounted))], counted: rows.filter((r) => r.item && !/Hand/.test(r.slot)).length }
  }, [build, stage, progress.act, progress.level, progress.done, tree, ix, mine, tries, guide, setup])
}
export function Resistances() {
  const { detail: { build }, stage, progress, update } = useBuild()
  const r = useResists()
  const [editing, setEditing] = useState<string | null>(null)
  if (!r.ix) return <Loading />
  const { ix, setup, rows, total } = r
  const set = (p: Partial<ResistSetup>) => update({ resist: { ...setup, ...p } })
  const setAll = (pick: 'mine' | 'guide') => set({ picks: { ...setup.picks, ...Object.fromEntries(rows.map(({ slot }) => [slot, r[pick][slot] ? pick : 'none'])) } })
  const level = progress.level ?? 100
  const weapons = ['set1', 'set2', 'set3'].filter((s) => s !== 'set3' || r.guide['mainHand.set3'] || r.mine['mainHand.set3'])
  const worn = rows.filter((x) => !/Hand/.test(x.slot) && x.item?.rarity !== 'unique').map((x) => ({
    slot: x.slot, mods: x.item?.mods.filter((m) => m.kind === 'explicit').map((m) => m.text) ?? [], base: x.item?.base ?? (() => { const c = choices(ix, build, stage, x.slot).preferred; return c ? bestBases(ix, c, level).now[0] ?? null : null })(),
  }))
  const missing = ELEMENTS.filter((e) => total[e].missing > 0)
  const Cells = ({ of }: { of: Record<Element, number> }) => <>{ELEMENTS.map((e) => <td key={e} className={of[e] ? '' : 'zero'}>{of[e] ? signed(of[e]) : '·'}</td>)}</>
  const Row = ({ name, of, children }: { name: ReactNode; of: Record<Element, number>; children?: ReactNode }) => <tr><th scope="row">{name}</th><td>{children}</td><Cells of={of} /></tr>
  return (
    <>
      <div className="row wrap fields">
        <label>Where you are<select id="my-act" value={r.act} onChange={(e) => update({ act: Number(e.target.value) })}>{ACTS.map((a, i) => <option key={a} value={i + 1}>{a}{i ? ` (−${i * 10}%)` : ''}</option>)}</select></label>
        <label>Weapon set<select value={setup.set} onChange={(e) => set({ set: e.target.value })}>{weapons.map((s) => <option key={s} value={s}>Set {s.slice(3)}</option>)}</select></label>
        <button onClick={() => setAll('mine')} disabled={!Object.keys(r.mine).length}>Use all mine</button><button onClick={() => setAll('guide')} disabled={!stage.gear.length}>Use all the guide’s</button>
      </div>
      {!progress.act && <p className="dim">{progress.level ? `Guessed from level ${progress.level}. Change it if you are somewhere else.` : 'Counting the endgame penalty until you say where you are.'}</p>}
      <div className="resists">{ELEMENTS.map((e) => { const t = total[e]; return (
        <section key={e} className={`resist ${e}`} aria-label={`${NAMES[e]} resistance`}>
          <h3>{NAMES[e]}</h3><p className="big">{signed(Math.round(t.shown)).replace(/^\+/, '')}%<small> of {t.cap}%</small></p>
          <div className="bar" role="presentation"><i style={{ width: `${Math.max(0, Math.min(100, (t.shown / t.cap) * 100))}%` }} /></div>
          <p className={t.missing ? 'bad' : 'good'}>{t.missing ? `${Math.round(t.missing)}% missing` : t.over ? `Capped, ${Math.round(t.over)}% to spare` : 'Capped'}</p>
        </section>
      ) })}</div>
      <div className="scroll"><table className="resist-table">
        <thead><tr><th scope="col">Slot</th><th scope="col">Counted item</th>{ELEMENTS.map((e) => <th scope="col" key={e}>{NAMES[e]}</th>)}</tr></thead>
        <tbody>
          {rows.map(({ slot, pick, item, resists }) => (
            <Row key={slot} name={slotName(slot).replace(/, set \d/, '')} of={resists.value}>
              <span className="row"><select aria-label={`Item for ${slotName(slot)}`} value={pick} onChange={(e) => { const v = e.target.value as Pick; set({ picks: { ...setup.picks, [slot]: v } }); if (v === 'try' && !r.tries[slot]) setEditing(slot) }}>
                <option value="none">Nothing</option>
                <option value="mine" disabled={!r.mine[slot]}>Mine: {r.mine[slot]?.name ?? 'not added'}</option>
                <option value="guide" disabled={!r.guide[slot]}>Guide: {r.guide[slot]?.name ?? 'none at this stage'}</option>
                <option value="try">Considering: {r.tries[slot]?.name ?? 'choose an item'}</option>
              </select>{pick === 'try' && <button className="plain" onClick={() => setEditing(slot)}>{item ? 'Change' : 'Choose'}</button>}</span>
            </Row>
          ))}
          {r.quests.map(({ quest: q, resists, on }) => <Row key={q.slug} name="Quest reward" of={on ? resists.value : none()}><Tick id={keys.quest(q.slug)} label={q.rewards.join(', ')}><span>{q.rewards.join(', ')}</span><small>{q.act}, {q.area}</small></Tick></Row>)}
          <Row name="Passives" of={setup.passives ? r.passives.value : none()}><label className="tick"><input type="checkbox" checked={setup.passives} onChange={(e) => set({ passives: e.target.checked })} /><span>Count the guide’s passives for {stage.title}</span></label></Row>
          <tr><th scope="row">Anything else</th><td className="dim">Jewels, buffs and so on</td>{ELEMENTS.map((e) => <td key={e}><input type="number" min={-500} max={500} aria-label={`Other ${e} resistance`} value={setup.extra[e] || ''} placeholder="0" onChange={(x) => set({ extra: { ...setup.extra, [e]: Math.max(-500, Math.min(500, Number(x.target.value) || 0)) } })} /></td>)}</tr>
          <Row name="Penalty" of={{ fire: -10 * (r.act - 1), cold: -10 * (r.act - 1), lightning: -10 * (r.act - 1), chaos: 0 }}>{ACTS[r.act - 1]}</Row>
        </tbody>
        <tfoot><tr><th scope="row">Total</th><td />{ELEMENTS.map((e) => <td key={e}>{signed(Math.round(total[e].total))}%</td>)}</tr></tfoot>
      </table></div>
      {!!r.notCounted.length && <details className="note"><summary>Not counted, because it depends on the situation</summary><ul>{r.notCounted.map((t) => <li key={t}>{t}</li>)}</ul></details>}
      {!!missing.length && <section><h3>Where the missing resistance could come from</h3>
        <p className="dim">{progress.level ? `The highest roll you can wear at level ${progress.level}, on a magic or rare item.` : 'The highest roll in the game. Enter your level under Upgrades to see what you can wear now.'} The cap is a must for fire, cold and lightning by the endgame; chaos matters less.</p>
        <div className="gaps">{missing.map((e) => { const fixes = gapFixes(ix, worn, level, e).slice(0, 5); return <section key={e} className={`resist ${e}`}><h4>{NAMES[e]}, {Math.round(total[e].missing)}% missing</h4>{fixes.length ? <ul className="plainlist">{fixes.map((f) => <li key={f.slot}>{slotName(f.slot)}: up to +{f.upTo}%{f.now ? `, now ${signed(f.now)}%` : ''}</li>)}</ul> : <p className="dim">Every slot already has the best roll.</p>}</section> })}</div></section>}
      <p className="dim">Uniques from a guide count with their lowest rolls, unless the guide gives the values.</p>
      {editing && <ItemEditor ix={ix} slot={editing} text={setup.tries[editing] ?? ''} level={level} title={`Considering: ${slotName(editing)}`} onClose={() => { if (!r.tries[editing]) set({ picks: { ...setup.picks, [editing]: r.mine[editing] ? 'mine' : 'none' } }); setEditing(null) }}
        onSave={(t) => { set({ tries: { ...setup.tries, [editing]: t }, picks: { ...setup.picks, [editing]: 'try' } }); setEditing(null) }} />}
    </>
  )
}

// ---------- stats to look for ----------
const ENOUGH = 5
const WHY: Record<Source, string> = { must: 'must have', guide: 'on the guide’s item', notes: 'author’s notes', gap: 'you are short of this', general: 'general advice' }
export function StatsToLookFor() {
  const { detail: { build }, stage, progress } = useBuild()
  const { ix, mine, total, counted } = useResists()
  // With most slots empty everything is "missing", which would bury the guide's advice.
  const gaps = counted >= ENOUGH
  const level = progress.level ?? 100
  const list = useMemo((): Wanted[] => {
    if (!ix) return []
    const used = new Set(build.stages.flatMap((s) => s.gear.map((g) => g.slot)))
    const slots = ['mainHand.set1', 'offHand.set1', 'mainHand.set2', 'offHand.set2'].filter((s) => s === 'mainHand.set1' || stage.gear.some((g) => g.slot === s) || mine[s])
    const missing = gaps ? Object.fromEntries(ELEMENTS.map((e) => [e, total[e].missing])) as Record<Element, number> : none()
    return [...slots, 'helmet', 'body', 'gloves', 'boots', 'amulet', 'leftRing', ...(used.has('extraRing') ? ['extraRing'] : []), 'belt'].map((s) =>
      wantedStats(ix, build, stage, s, level, mine[s] ?? null, missing)).filter((w) => w.stats.length || w.notes.lines.length || w.uniques.length)
  }, [ix, build, stage, level, mine, total, gaps])
  if (!ix) return <Loading />
  return (
    <>
      <LevelFields />
      {!progress.level && <p className="dim">Showing the best tiers in the game. Enter your level to see what you can wear now.</p>}
      <p className="dim">{gaps ? 'Resistances you are short of are moved up, based on the items picked under Resistances.' : `Pick at least ${ENOUGH} armour or jewellery items under Resistances and the resistances you are short of move up here.`}</p>
      {list.map((w) => <WantedSlot key={w.slot} w={w} level={level} second={w.slot === 'leftRing' ? mine.rightRing : undefined} hasMine={!!mine[w.slot]} />)}
      <p className="dim">Tiers assume a magic or rare item whose modifier you can wear at your level. Tier 1 is the best.</p>
    </>
  )
}
function WantedSlot({ w, level, second, hasMine }: { w: Wanted; level: number; second?: ParsedItem; hasMine: boolean }) {
  const kind = w.base && (isWeapon(w.base.type) || !w.base.sub ? w.base.type : `${w.base.sub} base`)
  const ring = /Ring$/.test(baseSlot(w.slot))
  return (
    <section className="wanted">
      <h3>{ring ? 'Rings' : slotName(w.slot).replace(', set 1', '')}{kind && !ring && !['Belt', 'Amulet'].includes(kind) && <small> {kind}</small>}</h3>
      {!!w.uniques.length && <p>Your guide uses {w.uniques.map((u, i) => <span key={u}>{i ? ' and ' : ''}<Term name={u} className="unique" /></span>)} here. {w.stats.length ? 'Until you have it, look for:' : ''}</p>}
      {w.from && <p className="dim">This stage lists no modifiers here, so these come from “{w.from.title}”.</p>}
      {!!w.stats.length && <ol className="stats">{w.stats.slice(0, 10).map((s) => {
        const own = s.have ?? second?.mods.find((m) => m.kind === 'explicit' && template(m.text) === template(s.text))?.text
        return (
          <li key={s.key} className={own ? 'have' : ''}>
            <span className="stat"><b>{s.best || !s.next ? s.text : s.text.replace(/\([\d.]+-[\d.]+\)|[\d.]+/g, '#')}</b>{s.tier && <em className="tier">T{s.tier}</em>}
              <small>{s.best ? s.nextLevel ? `Better from level ${s.nextLevel}` : 'The best tier there is' : s.nextLevel ? `Not before level ${s.nextLevel}` : 'Not a normal modifier: from runes, crafting or corruption'}{own ? <span className="good">. You have {own}</span> : ''}</small></span>
            <span className="why">{s.sources.map((x) => <small key={x} className={`src-${x}`}>{WHY[x]}{x === 'guide' || x === 'must' ? (s.asks ? `: ${s.asks}` : '') : ''}</small>)}</span>
          </li>
        )
      })}</ol>}
      {!!w.notes.lines.length && <blockquote>{w.notes.lines.slice(0, 6).map((l, i) => <p key={i}>{l}</p>)}</blockquote>}
      {!w.stats.length && !w.notes.lines.length && !hasMine && <p className="dim">Nothing specific at level {level}.</p>}
    </section>
  )
}
