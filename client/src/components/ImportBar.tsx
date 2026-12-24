import { useState } from 'react'
import type { Importer } from '../importer.ts'

const RESULT = { created: 'Saved to your library.', updated: 'This guide changed. The new version is saved.', unchanged: 'You already have the latest version.' }

export function ImportStatus({ importer }: { importer: Importer }) {
  const s = importer.state
  if (s.phase === 'idle') return null
  if (s.phase === 'working') return <p className="status" role="status"><span className="spin" />{s.text}</p>
  if (s.phase === 'failed') return <p className="status bad" role="alert">{s.error}</p>
  return <p className="status good" role="status">{RESULT[s.result.status]}</p>
}
export function ImportBar({ importer }: { importer: Importer }) {
  const [url, setUrl] = useState('')
  const busy = importer.state.phase === 'working'
  return (
    <div className="import">
      <form onSubmit={(e) => { e.preventDefault(); importer.start(url) }}>
        <label htmlFor="build-url">Mobalytics build link</label>
        <div className="row">
          <input id="build-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="mobalytics.gg/poe-2/builds/…" autoComplete="off" spellCheck={false} />
          <button className="primary" disabled={busy || !url.trim()}>Import build</button>
        </div>
      </form>
      <ImportStatus importer={importer} />
      <p className="dim">Or <button type="button" className="term" onClick={() => window.desktop.browse()}>browse guides on Mobalytics</button> and save the ones you like.</p>
    </div>
  )
}
