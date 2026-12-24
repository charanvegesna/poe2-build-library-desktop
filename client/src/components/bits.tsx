import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Rich } from '../../../shared/types.ts'
import { useBuild, useWiki } from '../ctx.tsx'

export function Icon({ src, size = 28 }: { src: string | null; size?: number }) {
  const [bad, setBad] = useState(false)
  if (!src || bad) return <span className="icon blank" style={{ width: size, height: size }} />
  return <img className="icon" src={src} alt="" width={size} height={size} loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} />
}
/** A game term that opens the wiki panel. */
export function Term({ name, icon, className = '' }: { name: string; icon?: string | null; className?: string }) {
  const open = useWiki()
  return <button className={`term ${className}`} onClick={() => open(name)} title={`Look up ${name} on the wiki`}>{icon !== undefined && <Icon src={icon} size={20} />}{name}</button>
}
export function RichText({ nodes }: { nodes: Rich[] }): ReactNode {
  return nodes.map((n, i) => {
    switch (n.t) {
      case 'text': {
        let out: ReactNode = n.text
        if (n.bold) out = <strong>{out}</strong>
        if (n.italic) out = <em>{out}</em>
        if (n.underline) out = <u>{out}</u>
        if (n.strike) out = <s>{out}</s>
        return <Fragment key={i}>{out}</Fragment>
      }
      case 'br': return <br key={i} />
      case 'ref': return <Term key={i} name={n.label} icon={n.icon} />
      case 'link': return <a key={i} href={n.url} target="_blank" rel="noreferrer noopener"><RichText nodes={n.kids} /></a>
      case 'h': { const H = n.level <= 3 ? 'h3' : 'h4'; return <H key={i}><RichText nodes={n.kids} /></H> }
      case 'quote': return <blockquote key={i}><RichText nodes={n.kids} /></blockquote>
      default: { const T = n.t; return <T key={i}><RichText nodes={n.kids} /></T> }
    }
  })
}
export const Prose = ({ nodes }: { nodes: Rich[] }) => (nodes.length ? <div className="prose"><RichText nodes={nodes} /></div> : null)

export function Tick({ id, label, children }: { id: string; label: string; children?: ReactNode }) {
  const { progress, toggle } = useBuild()
  const on = progress.done.includes(id)
  return <label className={on ? 'tick on' : 'tick'}><input type="checkbox" checked={on} onChange={() => toggle(id)} aria-label={label} />{children}</label>
}
export function Dialog({ open, onClose, className, label, children }: { open: boolean; onClose: () => void; className: string; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    if (open && !d.open) { d.showModal(); d.querySelector<HTMLElement>('[data-start]')?.focus() }
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog ref={ref} className={className} aria-label={label} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose() }}>
      {open && children}
    </dialog>
  )
}
