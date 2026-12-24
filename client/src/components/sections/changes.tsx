import { useEffect, useState } from 'react'
import type { ChangeGroup } from '../../../../shared/types.ts'
import { api, day, moment } from '../../api.ts'
import { useBuild } from '../../ctx.tsx'
import { Prose } from '../bits.tsx'

const SIGN = { added: '+', removed: '−', changed: '~', reordered: '↕' }
export function Changes() {
  const { detail: { build, snapshots, summary }, refresh } = useBuild()
  const [to, setTo] = useState(snapshots[0].id)
  const at = snapshots.findIndex((s) => s.id === to)
  const from = snapshots[at + 1]
  const [groups, setGroups] = useState<ChangeGroup[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    setGroups(null); setError('')
    if (!from) return
    let live = true
    api.diff(summary.id, from.id, to).then((g) => { if (live) setGroups(g) }, (e: Error) => { if (live) setError(e.message) })
    return () => { live = false }
  }, [summary.id, from?.id, to])
  // Opening this section is what clears the "Changed" badge.
  useEffect(() => { if (summary.hasUnseenChanges) api.seen(summary.id).then(refresh, () => {}) }, [summary.id, summary.hasUnseenChanges, refresh])

  const log = build.sections.filter((s) => s.kind === 'changelog')
  const stages = Map.groupBy(groups ?? [], (g) => g.stage ?? 'Whole guide')
  return (
    <>
      {log.map((s, i) => <section key={i}><h3>Author’s {s.title.toLowerCase()}</h3><Prose nodes={s.body} /></section>)}
      {snapshots.length > 1 ? (
        <>
          <div className="row wrap fields"><label>Version<select value={to} onChange={(e) => setTo(Number(e.target.value))}>{snapshots.slice(0, -1).map((s) => <option key={s.id} value={s.id}>Updated {day(s.updatedAt)}, saved {moment(s.capturedAt)}</option>)}</select></label></div>
          <p className="dim">Compared with the version updated {day(from.updatedAt)}, saved {moment(from.capturedAt)}.</p>
          {error && <p className="status bad" role="alert">{error}</p>}
          {!groups && !error && <p className="status"><span className="spin" />Comparing versions…</p>}
          {groups?.length === 0 && <p>No differences between these versions.</p>}
          {[...stages].map(([stage, gs]) => (
            <section key={stage}><h3>{stage}</h3>
              {gs.map((g, i) => <div key={i} className="change-group"><h4>{g.area}</h4><ul>{g.changes.map((c, j) => <li key={j} className={c.kind}><b aria-label={c.kind}>{SIGN[c.kind]}</b><span>{c.label}{c.detail && <small>{c.detail}</small>}</span></li>)}</ul></div>)}
            </section>
          ))}
        </>
      ) : <p className="dim">You have one saved version, from {moment(snapshots[0].capturedAt)}. When the author changes the guide, use “Check for update” and the differences will be listed here. Edits made before your first import can’t be shown.</p>}
    </>
  )
}
