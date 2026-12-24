import type { Gem, Stage } from '../../../../shared/types.ts'
import { keys } from '../../../../shared/plan.ts'
import { useBuild } from '../../ctx.tsx'
import { Icon, Prose, Term, Tick } from '../bits.tsx'

export function useNodeName() {
  const { tree } = useBuild()
  const names = new Map(tree?.nodes.map((n) => [n.id, n]))
  return (id: string) => {
    const n = names.get(id), o = tree?.options[id]
    return { name: n?.name ?? o?.name ?? (tree ? `Unknown node ${id}` : '…'), stats: n?.stats ?? o?.stats ?? [], big: n?.kind === 'notable' || n?.kind === 'keystone' || n?.kind === 'jewel' }
  }
}
export function SkillOrder() {
  const { stage, previous } = useBuild()
  const old = new Map(previous?.gems.map((g) => [g.slug, g]))
  const dropped = previous?.gems.filter((g) => !stage.gems.some((x) => x.slug === g.slug)) ?? []
  const compare = !!previous?.gems.length
  const isNew = (g: Gem, s?: string) => compare && (s ? !!old.get(g.slug) && !old.get(g.slug)!.supports.some((x) => x.slug === s) : !old.has(g.slug))
  if (!stage.gems.length) return <p className="dim">This stage lists no skill gems. Pick another stage above.</p>
  return (
    <>
      {stage.attributes && <p className="dim">Support gems need {stage.attributes.str} Str, {stage.attributes.dex} Dex and {stage.attributes.int} Int.</p>}
      <ol className="skills">
        {stage.gems.map((g, i) => (
          <li key={i}>
            <Tick id={keys.gem(g.slug)} label={`Got ${g.name}`} />
            <Icon src={g.icon} size={42} />
            <div>
              <h3><Term name={g.name} />{g.level && <small>level {g.level}</small>}{g.weaponSet && <small className={`set${g.weaponSet}`}>weapon set {g.weaponSet}</small>}{isNew(g) && <span className="badge">New</span>}</h3>
              <ul className="supports">
                {g.supports.map((s, j) => <li key={j}><Tick id={keys.support(g.slug, s.slug)} label={`Got ${s.name} for ${g.name}`} /><Term name={s.name} icon={s.icon} />{isNew(g, s.slug) && <span className="badge">New</span>}</li>)}
              </ul>
            </div>
          </li>
        ))}
      </ol>
      {!!dropped.length && <p className="note">Dropped since {previous!.title}: {dropped.map((g) => g.name).join(', ')}</p>}
    </>
  )
}

/** Passives first taken in this stage, in the order the guide stores them. */
export function newPassives(s: Stage, prev: Stage | null) {
  const had = new Set(prev?.tree.main)
  return s.tree.main.filter((id) => !had.has(id))
}
export function LevelOrder() {
  const { detail: { build }, stage, setStage } = useBuild()
  const node = useNodeName()
  return (
    <>
      <p className="dim">Passives are numbered in path order: the order stored in the guide. It’s always a connected path, but the author may suggest a different priority in the notes.</p>
      <ol className="timeline">
        {build.stages.map((s, i) => {
          const prev = build.stages.slice(0, i).findLast((p) => p.tree.main.length) ?? null
          const list = newPassives(s, prev), offset = s.tree.main.length - list.length
          return (
            <li key={s.id} className={s.id === stage.id ? 'current' : ''}>
              <details open={s.id === stage.id}>
                <summary><strong>{s.title}</strong><span className="dim">{s.tree.main.length ? `${s.tree.main.length} passives, ${list.length} new` : 'no passive tree'}{s.gems.length ? `, ${s.gems.length} skills` : ''}</span></summary>
                {s.id !== stage.id && <button onClick={() => setStage(s.id)}>Use this stage everywhere</button>}
                <Prose nodes={s.description} />
                {!!list.length && <ol className="path" start={offset + 1}>{list.map((id) => { const n = node(id); return <li key={id} className={n.big ? 'big' : ''}><Tick id={keys.passive(id)} label={n.name}><span>{n.name}</span><small>{n.stats.join(', ')}</small></Tick></li> })}</ol>}
              </details>
            </li>
          )
        })}
      </ol>
    </>
  )
}
export function Quests() {
  const { detail: { build }, progress } = useBuild()
  const acts = Map.groupBy(build.quests, (q) => q.act)
  const done = build.quests.filter((q) => progress.done.includes(keys.quest(q.slug))).length
  return (
    <>
      <p className="dim">{done} of {build.quests.length} done</p>
      <Prose nodes={build.questNotes} />
      <div className="columns">
        {[...acts].map(([act, qs]) => (
          <section key={act}><h3>{act}</h3><ul className="plainlist">{qs.map((q) => <li key={q.slug}><Tick id={keys.quest(q.slug)} label={q.name}><span>{q.rewards.join(', ')}</span><small>{[q.area, q.name].filter(Boolean).join(', ')}</small></Tick></li>)}</ul></section>
        ))}
      </div>
    </>
  )
}
