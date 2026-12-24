import { useEffect, useMemo, useRef, useState } from 'react'
import { keys, stageForLevel, stageStart, stageNeeds, withoutStarts, type Need } from '../../../../shared/plan.ts'
import type { Build, Stage } from '../../../../shared/types.ts'
import { api } from '../../api.ts'
import { useBuild } from '../../ctx.tsx'
import { Icon, Term, Tick } from '../bits.tsx'
import { TreeCanvas, type Mark } from '../TreeCanvas.tsx'
import { useNodeName } from './leveling.tsx'

const ratio = (done: number, all: number) => (all ? `${done} of ${all}` : 'none listed')
export function MyProgress() {
  const { detail: { build }, progress, update, go } = useBuild()
  const node = useNodeName()
  const stage = build.stages.find((s) => s.id === progress.stageId) ?? build.stages[0]
  const has = (k: string) => progress.done.includes(k)
  const needs = stageNeeds(stage)
  const path = [...stage.tree.main, ...stage.tree.ascendancy]
  const nextPassives = path.filter((id) => !has(keys.passive(id)))
  const leveled = build.stages.some((s) => stageStart(s.title) !== null)
  const quests = build.quests.filter((q) => !has(keys.quest(q.slug)))
  return (
    <>
      <div className="row wrap fields">
        <label>My level<input type="number" min={1} max={100} value={progress.level ?? ''} onChange={(e) => {
          const level = e.target.value ? Math.min(100, Math.max(1, Math.round(Number(e.target.value)))) : null
          update({ level, stageId: (level && stageForLevel(build, level)?.id) || progress.stageId })
        }} /></label>
        <label>My stage<select value={stage.id} onChange={(e) => update({ stageId: e.target.value })}>{build.stages.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
      </div>
      {!leveled && <p className="dim">This guide names its stages without levels, so pick your stage yourself.</p>}
      <dl className="totals">
        <div><dt>Passives</dt><dd>{ratio(path.length - nextPassives.length, path.length)}</dd></div>
        <div><dt>Gems</dt><dd>{ratio(needs.filter((n) => n.kind === 'gem' && has(n.key)).length, needs.filter((n) => n.kind === 'gem').length)}</dd></div>
        <div><dt>Gear</dt><dd>{ratio(needs.filter((n) => n.kind === 'gear' && has(n.key)).length, needs.filter((n) => n.kind === 'gear').length)}</dd></div>
        <div><dt>Quest rewards</dt><dd>{ratio(build.quests.length - quests.length, build.quests.length)}</dd></div>
      </dl>
      <h3 className="gap">Do next</h3>
      <div className="columns">
        <section><h4>Passives</h4>{nextPassives.length ? <ul className="plainlist">{nextPassives.slice(0, 6).map((id) => { const n = node(id); return <li key={id}><Tick id={keys.passive(id)} label={n.name}><span>{n.name}</span><small>{n.stats.join(', ')}</small></Tick></li> })}</ul> : <p className="dim">All passives for this stage are ticked.</p>}
          {nextPassives.length > 6 && <button onClick={() => update({ done: [...progress.done, ...nextPassives.map(keys.passive)] })}>Tick all {nextPassives.length}</button>}</section>
        <section><h4>Gems and gear</h4>{needs.some((n) => !has(n.key)) ? <ul className="plainlist">{needs.filter((n) => !has(n.key)).slice(0, 6).map((n) => <NeedRow key={n.key} need={n} />)}</ul> : <p className="dim">You have everything for this stage.</p>}
          <button onClick={() => go('shopping')}>Open shopping list</button></section>
        {!!build.quests.length && <section><h4>Quest rewards</h4>{quests.length ? <ul className="plainlist">{quests.slice(0, 4).map((q) => <li key={q.slug}><Tick id={keys.quest(q.slug)} label={q.name}><span>{q.rewards.join(', ')}</span><small>{q.act}, {q.area}</small></Tick></li>)}</ul> : <p className="dim">All done.</p>}</section>}
      </div>
    </>
  )
}
const NeedRow = ({ need: n }: { need: Need }) => (
  <li className="need"><Tick id={n.key} label={`Got ${n.name}`} /><Icon src={n.icon} size={26} /><span><Term name={n.name} /><small>{n.detail}</small></span>{n.tradeUrl && <a href={n.tradeUrl} target="_blank" rel="noreferrer noopener">Trade</a>}</li>
)
export function Shopping() {
  const { detail: { build }, progress } = useBuild()
  const i = Math.max(0, build.stages.findIndex((s) => s.id === progress.stageId))
  const now = stageNeeds(build.stages[i]), next = build.stages[i + 1]
  const have = (n: Need) => progress.done.includes(n.key)
  const later = next ? stageNeeds(next).filter((n) => !now.some((m) => m.key === n.key)) : []
  const List = ({ title, all }: { title: string; all: Need[] }) => {
    const open = all.filter((n) => !have(n))
    return (
      <section><h3>{title}</h3><p className="dim">{all.length ? open.length ? `${open.length} still to get, ${all.length - open.length} ticked off` : 'You have everything here.' : 'Nothing extra listed.'}</p>
        <div className="columns">{(['gem', 'gear'] as const).map((k) => { const l = open.filter((n) => n.kind === k); return !!l.length && <section key={k}><h4>{k === 'gem' ? 'Gems' : 'Gear'}</h4><ul className="plainlist">{l.map((n) => <NeedRow key={n.key} need={n} />)}</ul></section> })}</div>
      </section>
    )
  }
  return <><p className="dim">Based on the stage set in My progress.</p><List title={`Now: ${build.stages[i].title}`} all={now} />{next && <List title={`Coming up: ${next.title}`} all={later} />}</>
}
export function Notes() {
  const { detail } = useBuild()
  const id = detail.summary.id
  const [text, setText] = useState(detail.notes)
  const [state, setState] = useState('Saved automatically.')
  const saved = useRef(detail.notes)
  const latest = useRef(text); latest.current = text
  const save = useRef(async () => {})
  save.current = async () => {
    const body = latest.current
    if (body === saved.current) return
    try { await api.saveNotes(id, body); saved.current = body; detail.notes = body; setState('Saved.') } catch (e) { setState(`Not saved: ${(e as Error).message}`) }
  }
  useEffect(() => {
    if (text === saved.current) return
    setState('Saving…')
    const t = setTimeout(() => save.current(), 600)
    return () => clearTimeout(t)
  }, [text])
  useEffect(() => () => { void save.current() }, [])
  return <><label htmlFor="notes" className="dim">Your notes stay when the guide updates.</label><textarea id="notes" rows={16} value={text} onChange={(e) => setText(e.target.value)} /><p className="dim" role="status">{state}</p></>
}

const A = '#e0b458', B = '#5a9be0', BOTH = '#aeb5bf'
export function Compare() {
  const { detail, builds, stage, previous, tree } = useBuild()
  const mine = detail.summary.id
  const [other, setOther] = useState<{ id: number; build: Build }>({ id: mine, build: detail.build })
  const [error, setError] = useState('')
  const [bStage, setBStage] = useState(() => (previous ?? detail.build.stages.find((s) => s.id !== stage.id) ?? stage).id)
  const [aStage, setAStage] = useState(stage.id)
  const a = detail.build.stages.find((s) => s.id === aStage) ?? stage
  const b = other.build.stages.find((s) => s.id === bStage) ?? other.build.stages[0]
  const marks = useMemo(() => {
    const all = (s: Stage) => new Set([...s.tree.main, ...s.tree.set1, ...s.tree.set2]), x = all(a), y = all(b), m = new Map<string, Mark>()
    for (const id of x) m.set(id, y.has(id) ? { color: BOTH, label: 'In both' } : { color: A, label: 'Only in A' })
    for (const id of y) if (!x.has(id)) m.set(id, { color: B, label: 'Only in B' })
    return m
  }, [a, b])
  const count = (c: string) => [...marks.values()].filter((m) => m.color === c).length
  const Columns = ({ title, x, y }: { title: string; x: string[]; y: string[] }) => {
    const only = (p: string[], q: string[]) => [...new Set(p)].filter((v) => !q.includes(v))
    const cell = (l: string[]) => <td>{l.length ? <ul className="plainlist">{l.map((v) => <li key={v}>{v}</li>)}</ul> : <span className="dim">none</span>}</td>
    return <tr><th scope="row">{title}</th>{cell(only(x, y))}{cell([...new Set(x)].filter((v) => y.includes(v)))}{cell(only(y, x))}</tr>
  }
  const pick = async (id: number) => {
    setError('')
    try { const d = id === mine ? detail : await api.build(id); setOther({ id, build: tree && id !== mine ? withoutStarts(d.build, tree) : d.build }); setBStage(d.build.stages[0].id) } catch (e) { setError((e as Error).message) }
  }
  return (
    <>
      <div className="row wrap fields">
        <label><span style={{ color: A }}>A: {detail.build.name}</span><select value={a.id} onChange={(e) => setAStage(e.target.value)}>{detail.build.stages.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
        <label><span style={{ color: B }}>B</span><select value={other.id} onChange={(e) => pick(Number(e.target.value))}>{builds.map((x) => <option key={x.id} value={x.id}>{x.id === mine ? 'This build' : x.name}</option>)}</select></label>
        <label>Stage of B<select value={b.id} onChange={(e) => setBStage(e.target.value)}>{other.build.stages.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
      </div>
      {error && <p className="status bad" role="alert">{error}</p>}
      <div className="scroll"><table><thead><tr><th></th><th style={{ color: A }}>Only in A</th><th>In both</th><th style={{ color: B }}>Only in B</th></tr></thead><tbody>
        <tr><th scope="row">Passives</th><td>{count(A)}</td><td>{count(BOTH)}</td><td>{count(B)}</td></tr>
        <Columns title="Skills" x={a.gems.map((g) => g.name)} y={b.gems.map((g) => g.name)} />
        <Columns title="Supports" x={a.gems.flatMap((g) => g.supports.map((s) => s.name))} y={b.gems.flatMap((g) => g.supports.map((s) => s.name))} />
        <Columns title="Gear" x={a.gear.map((g) => g.item.name)} y={b.gear.map((g) => g.item.name)} />
      </tbody></table></div>
      {tree && !!marks.size && <TreeCanvas tree={tree} marks={marks} fitKey={`${a.id}/${other.id}/${b.id}`} height="60vh" label="Both passive trees overlaid" />}
    </>
  )
}
