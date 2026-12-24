import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { BrowseState } from '../../shared/desktop.ts'
import './styles.css'

/** Toolbar above the Mobalytics page in the Browse guides window. */
function Toolbar() {
  const [s, set] = useState<BrowseState | null>(null)
  useEffect(() => window.desktop.toolbar.onState(set), [])
  const act = window.desktop.toolbar.act
  return (
    <div className="browse-bar">
      <button onClick={() => act('back')} disabled={!s?.canBack} aria-label="Back">←</button>
      <button onClick={() => act('forward')} disabled={!s?.canForward} aria-label="Forward">→</button>
      <button onClick={() => act('reload')} aria-label="Reload">↻</button>
      <span className="where" title={s?.url}>{s?.loading && <span className="spin" style={{ display: 'inline-block', verticalAlign: '-2px', marginRight: 8 }} />}{s?.url.replace(/^https:\/\//, '')}</span>
      {s?.message && <span className={`status ${s.message.kind}`} role="status">{s.message.text}</span>}
      <button className="primary" onClick={() => act('save')} disabled={!s?.isBuild || s.saving} title={s?.isBuild ? undefined : 'Open a build guide first'}>{s?.saving ? 'Saving…' : 'Save this build'}</button>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<Toolbar />)
