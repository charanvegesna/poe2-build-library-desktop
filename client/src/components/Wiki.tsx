import DOMPurify from 'dompurify'
import { useEffect, useRef, useState } from 'react'
import { api, type WikiHit, type WikiPage } from '../api.ts'
import { Icon } from './bits.tsx'

export function WikiSearch({ onOpen }: { onOpen: (title: string) => void }) {
  const [text, setText] = useState('')
  const [hits, setHits] = useState<WikiHit[] | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(-1)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setHits(null); setError(''); setAt(-1)
    if (text.trim().length < 2) return
    const stop = new AbortController()
    const t = setTimeout(() => {
      api.wikiSearch(text.trim(), stop.signal).then(setHits, (e: Error) => { if (e.name !== 'AbortError') setError(e.message) })
    }, 350)
    return () => { clearTimeout(t); stop.abort() }
  }, [text])
  useEffect(() => {
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [])
  const pick = (title: string) => { setOpen(false); onOpen(title) }

  return (
    <div className="wiki-search" ref={box}>
      <input type="search" role="combobox" aria-expanded={open && !!hits} aria-controls="wiki-hits" aria-activedescendant={at >= 0 ? `hit-${at}` : undefined}
        aria-label="Search the PoE2 wiki" placeholder="Search items, gems and mechanics on the wiki" value={text}
        onChange={(e) => { setText(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false)
          if (!hits?.length) return
          if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setAt((a) => Math.min(hits.length - 1, a + 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(0, a - 1)) }
          if (e.key === 'Enter') pick(hits[Math.max(0, at)].title)
        }} />
      {open && text.trim().length >= 2 && (
        <ul className="hits" id="wiki-hits" role="listbox">
          {error ? <li className="dim" role="alert">{error}</li> : !hits ? <li className="dim">Searching…</li> : !hits.length ? <li className="dim">Nothing on the wiki matches “{text.trim()}”.</li>
            : hits.map((h, i) => (
              <li key={h.title} id={`hit-${i}`} role="option" aria-selected={i === at} className={i === at ? 'at' : ''} onClick={() => pick(h.title)}>
                {h.icon ? <Icon src={h.icon} size={32} /> : <span className="icon" style={{ width: 32 }} />}
                <span><strong className={h.rarity === 'Unique' ? 'unique' : ''}>{h.title}</strong><small>{h.itemClass ? [h.itemClass, h.level && Number(h.level) > 1 ? `level ${h.level}` : ''].filter(Boolean).join(', ') : 'Wiki page'}</small></span>
              </li>
            ))}
        </ul>
      )}
    </div>
  )
}

/** Wiki HTML is cleaned first, then links and images are pointed at this app. */
function clean(html: string): DocumentFragment {
  const f = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true, FORBID_TAGS: ['style', 'form', 'input', 'button', 'video', 'audio', 'svg', 'math'], FORBID_ATTR: ['style', 'id', 'srcset'], ALLOW_DATA_ATTR: false,
  }) ?? document.createDocumentFragment()
  f.querySelectorAll('.navbox, .mw-empty-elt, .c-item-hoverbox__display, .hoverbox__display, .noprint, .reference').forEach((n) => n.remove())
  f.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') ?? ''
    if (src.startsWith('/images/')) { img.src = `/api/wiki/image?path=${encodeURIComponent(src.split('?')[0])}`; img.loading = 'lazy' } else img.remove()
  })
  f.querySelectorAll('a').forEach((a) => {
    const href = a.getAttribute('href') ?? ''
    if (href.startsWith('/wiki/') && !/^\/wiki\/(File|Special|Category|Template)(:|%3A)/i.test(href)) return
    if (/^https:\/\//.test(href)) { a.target = '_blank'; a.rel = 'noreferrer noopener' } else a.replaceWith(...a.childNodes)
  })
  return f
}

const WIDTH_KEY = 'wiki-width', DEFAULT_WIDTH = 460, MIN_WIDTH = 300
/** Leaves room for the build beside the panel, or a sliver of it where the panel floats on top. */
const maxWidth = () => Math.max(MIN_WIDTH, window.innerWidth - (window.innerWidth > 1100 ? 380 : 40))
const clamp = (w: number) => Math.round(Math.min(maxWidth(), Math.max(MIN_WIDTH, w)))

/** Panel width, set by dragging or with the arrow keys, and remembered between visits. */
function useWidth() {
  const [wanted, setWanted] = useState(() => { try { return Number(localStorage.getItem(WIDTH_KEY)) || DEFAULT_WIDTH } catch { return DEFAULT_WIDTH } })
  const [, redraw] = useState(0)
  useEffect(() => { const on = () => redraw((n) => n + 1); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on) }, [])
  useEffect(() => { try { localStorage.setItem(WIDTH_KEY, String(wanted)) } catch { /* storage is off; the width lasts for this visit */ } }, [wanted])
  return [clamp(wanted), (w: number) => setWanted(clamp(w))] as const
}

export function WikiPanel({ title, onOpen, onClose }: { title: string; onOpen: (t: string) => void; onClose: () => void }) {
  const [page, setPage] = useState<WikiPage | null>(null)
  const [error, setError] = useState('')
  const [trail, setTrail] = useState<string[]>([])
  const body = useRef<HTMLDivElement>(null), scroller = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useWidth()
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    setPage(null); setError('')
    setTrail((t) => (t.at(-1) === title ? t : t.at(-2) === title ? t.slice(0, -1) : [...t, title]))
    const stop = new AbortController()
    api.wikiPage(title, stop.signal).then(setPage, (e: Error) => { if (e.name !== 'AbortError') setError(e.message) })
    return () => stop.abort()
  }, [title])
  useEffect(() => { if (page) { body.current?.replaceChildren(clean(page.html)); scroller.current?.scrollTo(0, 0) } }, [page])
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  return (
    <aside className={dragging ? 'wiki dragging' : 'wiki'} aria-label="Wiki" style={{ width }}>
      <div className="grip" role="separator" aria-orientation="vertical" aria-label="Resize wiki" tabIndex={0} title="Drag to resize. Double-click to reset."
        aria-valuenow={width} aria-valuemin={MIN_WIDTH} aria-valuemax={maxWidth()}
        onPointerDown={(e) => { if (e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); setDragging(true) } }}
        onPointerMove={(e) => { if (dragging) setWidth(document.documentElement.clientWidth - e.clientX) }}
        onPointerUp={() => setDragging(false)} onLostPointerCapture={() => setDragging(false)}
        onDoubleClick={() => setWidth(DEFAULT_WIDTH)}
        onKeyDown={(e) => {
          const to = { ArrowLeft: width + 30, ArrowRight: width - 30, Home: maxWidth(), End: MIN_WIDTH }[e.key]
          if (to !== undefined) { e.preventDefault(); setWidth(to) }
        }} />
      <div className="wiki-scroll" ref={scroller}>
      <header>
        {trail.length > 1 && <button className="plain" onClick={() => onOpen(trail.at(-2)!)} aria-label="Back">←</button>}
        <h2>{page?.title ?? title}</h2>
        <button className="plain" onClick={onClose} aria-label="Close wiki">✕</button>
      </header>
      {error && <p className="status bad" role="alert">{error}</p>}
      {!page && !error && <p className="status" role="status"><span className="spin" />Loading from the wiki…</p>}
      <div className="wiki-body" ref={body} hidden={!page} onClick={(e) => {
        const a = (e.target as Element).closest('a'), href = a?.getAttribute('href')
        if (!href?.startsWith('/wiki/')) return
        e.preventDefault()
        onOpen(decodeURIComponent(href.slice(6).split('#')[0]).replace(/_/g, ' '))
      }} />
      {page && <footer>From <a href={page.url} target="_blank" rel="noreferrer noopener">{page.title} on the PoE2 Wiki</a>, <a href="https://creativecommons.org/licenses/by-nc-sa/3.0/" target="_blank" rel="noreferrer noopener">CC BY-NC-SA 3.0</a></footer>}
      </div>
    </aside>
  )
}
