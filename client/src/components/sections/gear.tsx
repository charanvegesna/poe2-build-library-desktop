import { readableAffix } from '../../../../shared/normalize.ts'
import type { Item } from '../../../../shared/types.ts'
import { keys } from '../../../../shared/plan.ts'
import type { ItemFacts } from '../../api.ts'
import { useBuild } from '../../ctx.tsx'
import { Icon, Prose, Term, Tick } from '../bits.tsx'
import { EquipmentBoard, ItemText, useItemFacts } from '../Equipment.tsx'
import { useNodeName } from './leveling.tsx'

const Trade = ({ url }: { url: string | null }) => (url ? <a href={url} target="_blank" rel="noreferrer noopener">Find on trade site</a> : null)
function ItemCard({ slot, label, item, facts }: { slot: string; label: string; item: Item; facts?: ItemFacts }) {
  return (
    <article className={item.unique ? 'item is-unique' : 'item'}>
      <header><Icon src={item.icon} size={46} /><div><small>{label}</small><h3><Term name={item.name} className={item.unique ? 'unique' : ''} /></h3></div><Tick id={keys.gear(slot, item.slug)} label={`Got ${item.name}`} /></header>
      <ItemText item={item} facts={facts} />
      <Trade url={item.tradeUrl} />
    </article>
  )
}
export function Equipment() {
  const { stage } = useBuild()
  const facts = useItemFacts(stage.gear.map((g) => g.item.name))
  return (
    <>
      {stage.gear.length ? <EquipmentBoard stage={stage} gear={stage.gear} facts={facts} /> : <p className="dim">This stage lists no equipment.</p>}
      {!!stage.gearPriority.length && <section><h3>Equipment priority</h3><ol className="ranked">{stage.gearPriority.map((p, i) => <li key={i}><Icon src={p.icon} size={34} /><span><Term name={p.name} /><small>{p.slot}</small>{p.note && <small>{p.note}</small>}</span></li>)}</ol></section>}
      {!!stage.gearNotes.length && <section><h3>Author’s notes</h3><Prose nodes={stage.gearNotes} /></section>}
      {!!stage.gear.length && <details className="gear-list"><summary>Show all items as a list</summary><div className="cards">{stage.gear.map((g) => <ItemCard key={g.slot} slot={g.slot} label={g.label} item={g.item} facts={facts[g.item.name]} />)}</div></details>}
      {stage.gear.some((g) => facts[g.item.name]) && <p className="dim">Details the guide leaves out, such as requirements and unique modifiers, come from the <a href="https://www.poe2wiki.net" target="_blank" rel="noreferrer noopener">PoE2 Wiki</a> (CC BY-NC-SA 3.0).</p>}
    </>
  )
}
export function Jewels() {
  const { stage, detail: { build } } = useBuild()
  const node = useNodeName()
  return (
    <>
      <section><h3>{build.ascendancy ?? 'Ascendancy'}</h3>
        {stage.tree.ascendancy.length ? <ol className="path">{stage.tree.ascendancy.map((id) => { const n = node(id); return <li key={id} className={n.big ? 'big' : ''}><Tick id={keys.passive(id)} label={n.name}><span>{n.name}</span><small>{n.stats.join(', ')}</small></Tick></li> })}</ol>
          : <p className="dim">No ascendancy points at this stage.</p>}
      </section>
      <section><h3>Jewels</h3>
        {stage.jewels.length ? <div className="cards">{stage.jewels.map((j, i) => (
          <article key={i} className={j.unique ? 'item is-unique' : 'item'}>
            <header><Icon src={j.icon} size={40} /><div><small>{j.node ? 'Goes in a specific tree socket' : 'Any socket'}</small><h3><Term name={j.name} className={j.unique ? 'unique' : ''} /></h3></div><Tick id={keys.jewel(j.slug, j.node)} label={`Got ${j.name}`} /></header>
            <ul className="mods">{j.affixes.map((a, k) => <li key={k}>{readableAffix(a)}</li>)}</ul><Trade url={j.tradeUrl} />
          </article>
        ))}</div> : <p className="dim">No jewels at this stage.</p>}
      </section>
    </>
  )
}
export function Atlas() {
  const { stage, detail: { build }, setStage } = useBuild()
  if (!stage.atlas.length && !stage.atlasNotes.length) {
    const s = build.stages.filter((x) => x.atlas.length || x.atlasNotes.length)
    return <p className="dim">No atlas choices at this stage. See {s.map((x, i) => <span key={x.id}>{i ? ' or ' : ''}<button className="term" onClick={() => setStage(x.id)}>{x.title}</button></span>)}.</p>
  }
  return (
    <>
      <Prose nodes={stage.atlasNotes} />
      {!!stage.atlas.length && <p className="note">The guide stores atlas choices as node numbers only, and the app has no atlas names to match them with. Use the original guide to see the layout.</p>}
      <div className="columns">{stage.atlas.map((a) => <section key={a.key}><h3>{a.label}</h3><details><summary>{a.nodes.length} nodes</summary><p className="dim">{a.nodes.join(', ')}</p></details></section>)}</div>
      <p><a href={build.url} target="_blank" rel="noreferrer noopener">See the atlas tree on Mobalytics</a></p>
    </>
  )
}
