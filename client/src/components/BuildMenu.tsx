import { useState } from 'react'
import type { BuildSummary } from '../../../shared/types.ts'
import { api, day } from '../api.ts'
import type { Importer } from '../importer.ts'
import { Dialog, Icon } from './bits.tsx'
import { FreshBadge } from './Fresh.tsx'
import { ImportBar } from './ImportBar.tsx'

interface Props { open: boolean; onClose: () => void; builds: BuildSummary[]; current: number | null; onOpen: (id: number) => void; onRemoved: (id: number) => void; importer: Importer }

export function BuildMenu({ open, onClose, builds, current, onOpen, onRemoved, importer }: Props) {
  const [filter, setFilter] = useState('')
  const [removing, setRemoving] = useState<BuildSummary | null>(null)
  const [error, setError] = useState('')
  const f = filter.trim().toLowerCase()
  const shown = builds.filter((b) => `${b.name} ${b.author} ${b.className} ${b.ascendancy}`.toLowerCase().includes(f))
  return (
    <>
      <Dialog open={open} onClose={onClose} className="drawer" label="Saved builds">
        <header><h2>Saved builds</h2><button className="plain" onClick={onClose} aria-label="Close menu">✕</button></header>
        {builds.length > 4 && <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by name, class or author" aria-label="Filter saved builds" />}
        <ul className="builds">
          {shown.map((b) => (
            <li key={b.id} className={b.id === current ? 'current' : ''}>
              <button className="open" onClick={() => { onOpen(b.id); onClose() }} aria-current={b.id === current}>
                <Icon src={b.classIcon} size={38} />
                <span><strong>{b.name}</strong><small>{[b.ascendancy ?? b.className, `updated ${day(b.updatedAt)}`].filter(Boolean).join(', ')}</small></span>
                <FreshBadge build={b} />
                {b.hasUnseenChanges && <span className="badge">Changed</span>}
              </button>
              <button className="plain" onClick={() => { setError(''); setRemoving(b) }} aria-label={`Remove ${b.name}`} title="Remove">✕</button>
            </li>
          ))}
        </ul>
        {!builds.length && <p className="dim">Builds you import show up here.</p>}
        {!!builds.length && !shown.length && <p className="dim">No saved build matches “{filter}”.</p>}
        <h3>Import a build</h3>
        <ImportBar importer={importer} />
      </Dialog>
      <Dialog open={!!removing} onClose={() => setRemoving(null)} className="confirm" label="Remove build">
        <h2>Remove this build?</h2>
        <p>“{removing?.name}” will be deleted along with its saved versions, your notes and your progress. This can’t be undone.</p>
        {error && <p className="status bad" role="alert">{error}</p>}
        <div className="row end">
          <button onClick={() => setRemoving(null)}>Keep it</button>
          <button className="danger" onClick={async () => {
            const b = removing!
            try { await api.remove(b.id); setRemoving(null); onRemoved(b.id) } catch (e) { setError((e as Error).message) }
          }}>Remove build</button>
        </div>
      </Dialog>
    </>
  )
}
