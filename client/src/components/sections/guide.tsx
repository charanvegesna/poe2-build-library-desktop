import { useMemo, useState } from 'react'
import type { SectionKind } from '../../../../shared/types.ts'
import { keys } from '../../../../shared/plan.ts'
import { useBuild } from '../../ctx.tsx'
import { Icon, Prose, Term, Tick } from '../bits.tsx'
import { TreeCanvas, type Mark } from '../TreeCanvas.tsx'

export const MAIN = '#e0b458', SET1 = '#e0685a', SET2 = '#5a9be0', SET3 = '#8fbf6a'

function Texts({ kinds, heading = true }: { kinds: SectionKind[]; heading?: boolean }) {
  return useBuild().detail.build.sections.filter((s) => kinds.includes(s.kind)).map((s, i) => (
    <section key={i}>{heading && <h3>{s.title}</h3>}<Prose nodes={s.body} /></section>
  ))
}
export function Overview() {
  const { detail: { build }, stage } = useBuild()
  return (
    <>
      <Texts kinds={['overview']} heading={false} />
      <div className="pair"><Texts kinds={['strengths', 'weaknesses']} /></div>
      {!!stage.description.length && <section><h3>{stage.title}</h3><Prose nodes={stage.description} /></section>}
      {!!build.videos.length && <p><a href={build.videos[0]} target="_blank" rel="noreferrer noopener">Watch the author’s video guide</a></p>}
    </>
  )
}
export const HowItPlays = () => <Texts kinds={['plays']} />
export function More() {
  const { stage } = useBuild()
  return <><Texts kinds={['other']} />{stage.extra.map((s, i) => <section key={i}><h3>{s.title}</h3><Prose nodes={s.body} /></section>)}</>
}
export function Resources() {
  const { detail: { build } } = useBuild()
  const [copied, setCopied] = useState('')
  const copy = (text: string, what: string) => navigator.clipboard.writeText(text).then(() => setCopied(`${what} copied.`), () => setCopied('Copying was blocked. Select the text and copy it instead.'))
  const Code = ({ label, value }: { label: string; value: string }) => (
    <section><h3>{label}</h3><div className="row"><input readOnly value={value} aria-label={label} onFocus={(e) => e.target.select()} /><button onClick={() => copy(value, label)}>Copy</button></div></section>
  )
  return (
    <>
      <ul className="links">
        <li><a href={build.url} target="_blank" rel="noreferrer noopener">Original guide on Mobalytics</a></li>
        {build.videos.map((v) => <li key={v}><a href={v} target="_blank" rel="noreferrer noopener">Video guide</a></li>)}
        {build.author.links.map((l) => <li key={l.url}><a href={l.url} target="_blank" rel="noreferrer noopener">{build.author.name} on {l.label}</a></li>)}
      </ul>
      {build.pobCode && <Code label="Path of Building code" value={build.pobCode} />}
      {build.lootFilter && <Code label="Loot filter" value={build.lootFilter} />}
      <p role="status" className="dim">{copied}</p>
    </>
  )
}

export function GemPriority() {
  const { stage } = useBuild()
  const parents = new Map(stage.gems.map((g) => [g.slug, g.name]))
  return (
    <>
      {!!stage.priorityGems.length && (
        <ol className="ranked">
          {stage.priorityGems.map((g, i) => (
            <li key={i}><Icon src={g.icon} size={34} /><span><Term name={g.name} />{g.parent && g.parent !== g.slug && <small>for {parents.get(g.parent) ?? g.parent}</small>}{g.note && <small>{g.note}</small>}</span></li>
          ))}
        </ol>
      )}
      {!!stage.gemNotes.length && <section><h3>Author’s notes</h3><Prose nodes={stage.gemNotes} /></section>}
      {!stage.priorityGems.length && !stage.gemNotes.length && <p className="dim">The author gave no gem priority for this stage.</p>}
    </>
  )
}

export function SkillTree() {
  const { detail, stage, previous, tree } = useBuild()
  const [search, setSearch] = useState('')
  const known = useMemo(() => new Set(tree?.nodes.map((n) => n.id)), [tree])
  const view = useMemo(() => {
    const t = stage.tree, marks = new Map<string, Mark>(), notes = new Map<string, string>(), icons = new Map<string, string>()
    // A choice (such as which implant to take) is stored under its own id; show it on the node that offers it.
    const at = (id: string) => { const o = tree?.options[id]; if (o) { notes.set(o.node, `Choose ${o.name}: ${o.stats.join(', ')}`); icons.set(o.node, o.icon) } return o?.node ?? id }
    const put = (ids: string[], color: string, label: string) => ids.forEach((id) => marks.set(at(id), { color, label }))
    put(t.set3, SET3, 'Weapon set 3'); put(t.set2, SET2, 'Weapon set 2'); put(t.set1, SET1, 'Weapon set 1')
    for (const id of t.set1) if (t.set2.includes(id)) marks.set(at(id), { color: MAIN, label: 'Both weapon sets' })
    put(t.main, MAIN, 'Allocated'); put(t.ascendancy, MAIN, 'Allocated')
    for (const [id, a] of Object.entries(t.attributeChoice)) { const picture = { str: 'passives/plusstrength', dex: 'passives/plusdexterity', int: 'passives/plusintelligence' }[a]; if (picture) icons.set(id, picture) }
    for (const [id, a] of Object.entries(t.attributeChoice)) if (!notes.has(id)) notes.set(id, a === 'any' ? 'Any attribute' : `Choose ${{ str: 'Strength', dex: 'Dexterity', int: 'Intelligence' }[a] ?? a}`)
    const all = (s: typeof stage) => [...s.tree.main, ...s.tree.set1, ...s.tree.set2, ...s.tree.ascendancy]
    const before = new Set(previous ? all(previous) : [])
    return { marks, notes, icons, fresh: new Set(previous && before.size ? all(stage).filter((id) => !before.has(id)).map(at) : []) }
  }, [stage, previous, tree])
  if (!tree) return <p className="status"><span className="spin" />Loading the passive tree…</p>
  const missing = [...new Set([...stage.tree.main, ...stage.tree.set1, ...stage.tree.set2, ...stage.tree.set3, ...stage.tree.ascendancy])].filter((id) => !known.has(id) && !tree.options[id])
  const t = stage.tree, asc = detail.build.ascendancy
  const hasAsc = asc && tree.nodes.some((n) => n.asc === asc)
  if (!view.marks.size) return <p className="dim">This stage has no passive tree. Pick another stage above.</p>
  return (
    <>
      <div className="row wrap legend">
        <span style={{ color: MAIN }}>● {t.main.length} passives</span>
        {!!t.set1.length && <span style={{ color: SET1 }}>● {t.set1.length} for weapon set 1</span>}
        {!!t.set2.length && <span style={{ color: SET2 }}>● {t.set2.length} for weapon set 2</span>}
        {!!t.set3.length && <span style={{ color: SET3 }}>● {t.set3.length} for weapon set 3</span>}
        {!!view.fresh.size && <span>◯ {view.fresh.size} new since {previous!.title}</span>}
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find nodes by name or stat" aria-label="Find passive nodes" />
      </div>
      {!!missing.length && <p className="note">{missing.length} {missing.length === 1 ? 'passive in this guide is' : 'passives in this guide are'} not in the current game’s tree, so {missing.length === 1 ? 'it isn’t' : 'they aren’t'} drawn. The guide was probably made for an older patch.</p>}
      <div className={hasAsc ? 'trees' : ''}>
        <TreeCanvas tree={tree} {...view} search={search} fitKey={`${detail.summary.id}/${stage.id}`} height="min(68vh, 720px)" label={`Passive tree for ${stage.title} with ${t.main.length} passives allocated`} />
        {hasAsc && (
          <section><h3>{asc}</h3>
            <TreeCanvas tree={tree} ascendancy={asc} {...view} fitKey={asc!} height={300} label={`${asc} ascendancy tree`} />
            {!t.ascendancy.length && <p className="dim">No ascendancy points at this stage.</p>}
          </section>
        )}
      </div>
      {!!t.priority.length && <section><h3>Key passives</h3><p className="chips">{t.priority.map((p) => <Tick key={p.id} id={keys.passive(p.id)} label={p.name}>{p.name}</Tick>)}</p></section>}
      <Prose nodes={stage.treeNotes} />
    </>
  )
}
