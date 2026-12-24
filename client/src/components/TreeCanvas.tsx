import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Tree, TreeNode } from '../../../shared/tree.ts'

export interface Mark { color: string; label: string }
interface Props {
  tree: Tree
  /** Which part to draw: the main tree, or a single ascendancy. */
  ascendancy?: string | null
  marks: Map<string, Mark>
  /** Drawn with a ring: nodes that are new in this stage. */
  fresh?: Set<string>
  notes?: Map<string, string>
  /** Icons that differ from the node's own, such as the chosen attribute. */
  icons?: Map<string, string>
  search?: string
  /** The view re-centers on the marked nodes when this value changes. */
  fitKey: string
  height: number | string
  label: string
}

const RADIUS: Record<TreeNode['kind'], number> = { normal: 38, attribute: 38, notable: 60, keystone: 86, jewel: 60, start: 90, ascStart: 50, mastery: 0 }
/** Allocated notables stay big enough to recognise when zoomed out. In pixels. */
const LEAST: Partial<Record<TreeNode['kind'], number>> = { notable: 11, keystone: 14, jewel: 9 }
/** When zoomed out, nodes grow into the space around them, up to this factor, to reach a readable size. */
const GROW = 1.6, READABLE = 9
/** The game's frames cover half of a node, so they only appear once the icon inside is still clear. Radius in pixels. */
const FRAME_FROM = 20
/** Below this radius in pixels a picture is only a smudge, so a plain dot is drawn. */
const ART_FROM = 5
const FRAMES: Partial<Record<TreeNode['kind'], [string, string]>> = {
  normal: ['PSSkillFrameActive', 'PSSkillFrame'], attribute: ['PSSkillFrameActive', 'PSSkillFrame'], notable: ['NotableFrameAllocated', 'NotableFrameUnallocated'],
  keystone: ['KeystoneFrameAllocated', 'KeystoneFrameUnallocated'], jewel: ['JewelFrameAllocated', 'JewelFrameUnallocated'],
}
/** x, y, width, height, and for frames how much of the width is the hole and the visible edge. */
type Art = { image: HTMLImageElement; at: Record<string, number[]> }
let art: Art | null = null
let loading: Promise<Art> | null = null
async function loadArt(): Promise<Art> {
  const image = new Image()
  image.src = '/tree-art.webp'
  const [at] = await Promise.all([fetch('/tree-art.json').then((r) => { if (!r.ok) throw new Error('No tree art'); return r.json() as Promise<Art['at']> }), image.decode()])
  return (art = { image, at })
}
/** The tree works without pictures, so it is drawn right away and again once they are there. */
function useArt(): Art | null {
  const [a, set] = useState(art)
  useEffect(() => {
    let on = true
    loading ??= loadArt()
    loading.then((x) => { if (on) set(x) }, () => { loading = null })
    return () => { on = false }
  }, [])
  return a
}
const IDLE = '#3d444f', IDLE_LINE = '#2a2f37', FOUND = '#f4f6f8'

export function TreeCanvas({ tree, ascendancy = null, marks, fresh, notes, icons, search = '', fitKey, height, label }: Props) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null)
  const view = useRef({ x: 0, y: 0, k: 0.03 })
  const [hover, setHover] = useState<{ node: TreeNode; x: number; y: number } | null>(null)
  const frame = useRef(0)
  const pictures = useArt()

  const { nodes, edges, byId } = useMemo(() => {
    // Bigger nodes come last, so they are drawn on top of small ones when zoomed out.
    const nodes = tree.nodes.filter((n) => n.asc === ascendancy && n.kind !== 'mastery').sort((a, b) => RADIUS[a.kind] - RADIUS[b.kind])
    const byId = new Map(nodes.map((n) => [n.id, n]))
    return { nodes, byId, edges: tree.edges.filter((e) => byId.has(e.a) && byId.has(e.b)) }
  }, [tree, ascendancy])

  const found = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return null
    return new Set(nodes.filter((n) => { const t = `${n.name} ${n.stats.join(' ')}`.toLowerCase(); return words.every((w) => t.includes(w)) }).map((n) => n.id))
  }, [nodes, search])

  const paint = useCallback(() => {
    const el = canvas.current, ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const dpr = window.devicePixelRatio || 1, w = el.clientWidth, h = el.clientHeight
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr) }
    const { x, y, k } = view.current
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, el.width, el.height)
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (w / 2 - x * k), dpr * (h / 2 - y * k))
    const pad = 1400
    const l = x - w / 2 / k - pad, r = x + w / 2 / k + pad, t = y - h / 2 / k - pad, b = y + h / 2 / k + pad
    const seen = (n: TreeNode) => n.x > l && n.x < r && n.y > t && n.y < b
    const line = (e: Tree['edges'][number]) => {
      const p = byId.get(e.a)!, q = byId.get(e.b)!
      if (!seen(p) && !seen(q)) return
      if (e.arc) { ctx.moveTo(e.arc.cx + e.arc.r * Math.cos(e.arc.a0), e.arc.cy + e.arc.r * Math.sin(e.arc.a0)); ctx.arc(e.arc.cx, e.arc.cy, e.arc.r, e.arc.a0, e.arc.a1) }
      else { ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y) }
    }
    const on = (id: string) => marks.has(id) || /start/i.test(byId.get(id)!.kind)
    // Lines and nodes never get thinner than a readable size on screen.
    ctx.lineWidth = Math.max(10, 0.8 / k); ctx.strokeStyle = IDLE_LINE
    ctx.beginPath(); for (const e of edges) line(e); ctx.stroke()
    const colored = new Map<string, Tree['edges']>()
    for (const e of edges) {
      if (!on(e.a) || !on(e.b) || (!marks.has(e.a) && !marks.has(e.b))) continue
      const c = (marks.get(e.b) ?? marks.get(e.a))!.color
      colored.set(c, [...(colored.get(c) ?? []), e])
    }
    ctx.lineWidth = Math.max(20, 2 / k)
    for (const [c, es] of colored) { ctx.strokeStyle = c; ctx.beginPath(); es.forEach(line); ctx.stroke() }

    ctx.imageSmoothingQuality = 'medium'
    const picture = (name: string | undefined, n: TreeNode, width: number) => {
      const p = name ? pictures?.at[name] : undefined
      if (p) ctx.drawImage(pictures!.image, p[0], p[1], p[2], p[3], n.x - width / 2, n.y - (width * p[3]) / p[2] / 2, width, (width * p[3]) / p[2])
      return !!p
    }
    const drawArt = (n: TreeNode, size: number, m: Mark | undefined) => {
      if (size * k < FRAME_FROM && n.kind !== 'jewel') {
        const dim = ctx.globalAlpha
        if (!m && !found?.has(n.id)) ctx.globalAlpha = dim * 0.5
        const ok = picture(icons?.get(n.id) ?? n.icon, n, size * 2)
        ctx.globalAlpha = dim
        if (!ok) return false
        ctx.lineWidth = Math.max(size * 0.12, (m ? 2 : 1) / k); ctx.strokeStyle = m?.color ?? IDLE
        ctx.beginPath(); ctx.arc(n.x, n.y, size, 0, Math.PI * 2); ctx.stroke()
        return true
      }
      const usual = FRAMES[n.kind], names = n.frame && pictures!.at[n.frame[0]] && pictures!.at[n.frame[1]] ? n.frame : usual
      const name = names?.[m ? 0 : 1], f = name ? pictures!.at[name] : undefined
      if (!f || !name) return false
      const width = (size * 2) / f[5]
      ctx.fillStyle = '#121418'; ctx.beginPath(); ctx.arc(n.x, n.y, size * 0.92, 0, Math.PI * 2); ctx.fill()
      const dim = ctx.globalAlpha
      if (!m && !found?.has(n.id)) ctx.globalAlpha = dim * 0.45
      // Slightly larger than the hole, so no gap shows at the frame's inner edge.
      if (n.kind !== 'jewel') picture(icons?.get(n.id) ?? n.icon, n, width * f[4] * 1.08)
      ctx.globalAlpha = dim
      picture(name, n, width)
      if (m) { ctx.lineWidth = Math.max(size * 0.09, 1.4 / k); ctx.strokeStyle = m.color; ctx.beginPath(); ctx.arc(n.x, n.y, size + ctx.lineWidth / 2, 0, Math.PI * 2); ctx.stroke() }
      return true
    }

    for (const n of nodes) {
      if (!seen(n)) continue
      const m = marks.get(n.id), hit = found?.has(n.id)
      const hasIcon = pictures && !/start/i.test(n.kind), dot = Math.max(RADIUS[n.kind], (m ? 2.6 : hit ? 3 : 0.9) / k)
      const large = hasIcon ? Math.max(dot, Math.min(RADIUS[n.kind] * GROW, READABLE / k), m ? (LEAST[n.kind] ?? 0) / k : 0) : 0
      const drawn = large * k >= ART_FROM
      ctx.globalAlpha = found && !hit ? 0.35 : 1
      const pictured = drawn && drawArt(n, large, m), size = pictured ? large : dot
      if (!pictured) {
        ctx.beginPath()
        if (n.kind === 'keystone' || n.kind === 'jewel') {
          const s = size * 1.15
          if (n.kind === 'jewel') ctx.rect(n.x - s * 0.8, n.y - s * 0.8, s * 1.6, s * 1.6)
          else { ctx.moveTo(n.x, n.y - s); ctx.lineTo(n.x + s, n.y); ctx.lineTo(n.x, n.y + s); ctx.lineTo(n.x - s, n.y); ctx.closePath() }
        } else ctx.arc(n.x, n.y, size, 0, Math.PI * 2)
        ctx.fillStyle = m?.color ?? (hit ? FOUND : n.kind === 'start' ? '#59616d' : IDLE)
        ctx.fill()
      }
      if (hit || fresh?.has(n.id)) {
        ctx.lineWidth = Math.max(12, 1.6 / k); ctx.strokeStyle = FOUND
        ctx.beginPath(); ctx.arc(n.x, n.y, size + Math.max(18, 2.5 / k), 0, Math.PI * 2); ctx.stroke()
      }
      ctx.globalAlpha = 1
    }
  }, [nodes, edges, byId, marks, fresh, found, icons, pictures])

  const draw = useCallback(() => { cancelAnimationFrame(frame.current); frame.current = requestAnimationFrame(paint) }, [paint])

  const fit = useCallback((ids?: Iterable<string>) => {
    const el = canvas.current
    if (!el) return
    let pts = ids ? [...ids].map((id) => byId.get(id)).filter((n) => n !== undefined) : []
    if (!pts.length) pts = nodes
    if (!pts.length) return
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const pad = ascendancy ? 150 : 500
    view.current = {
      x: (x0 + x1) / 2, y: (y0 + y1) / 2,
      k: Math.min(1, el.clientWidth / (x1 - x0 + pad * 2), el.clientHeight / (y1 - y0 + pad * 2)),
    }
    draw()
  }, [byId, nodes, ascendancy, draw])

  // Re-center only when the caller asks for it, not on every redraw.
  const fitRef = useRef(fit); fitRef.current = fit
  const marksRef = useRef(marks); marksRef.current = marks
  useEffect(() => { fitRef.current(ascendancy ? undefined : marksRef.current.keys()) }, [fitKey, ascendancy])
  useEffect(() => { draw() }, [draw])
  useEffect(() => { if (found?.size && found.size <= 60) fitRef.current(found) }, [found])
  useEffect(() => {
    const ro = new ResizeObserver(() => draw())
    if (box.current) ro.observe(box.current)
    return () => ro.disconnect()
  }, [draw])

  const zoom = useCallback((factor: number, px?: number, py?: number) => {
    const el = canvas.current!, v = view.current
    const cx = (px ?? el.clientWidth / 2) - el.clientWidth / 2, cy = (py ?? el.clientHeight / 2) - el.clientHeight / 2
    const k = Math.min(1.5, Math.max(0.01, v.k * factor))
    view.current = { k, x: v.x + cx / v.k - cx / k, y: v.y + cy / v.k - cy / k }
    setHover(null); draw()
  }, [draw])

  useEffect(() => {
    const el = canvas.current!
    // React attaches wheel listeners as passive, which would scroll the page while zooming.
    const wheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), e.clientX - r.left, e.clientY - r.top) }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [zoom])

  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const move = (e: React.PointerEvent) => {
    const el = canvas.current!, r = el.getBoundingClientRect(), v = view.current
    const px = e.clientX - r.left, py = e.clientY - r.top
    const last = pointers.current.get(e.pointerId)
    if (last) {
      const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1]
      if (other) zoom(Math.hypot(px - other.x, py - other.y) / Math.max(1, Math.hypot(last.x - other.x, last.y - other.y)), (px + other.x) / 2, (py + other.y) / 2)
      else { view.current = { ...v, x: v.x - (px - last.x) / v.k, y: v.y - (py - last.y) / v.k }; setHover(null); draw() }
      pointers.current.set(e.pointerId, { x: px, y: py })
      return
    }
    const x = v.x + (px - el.clientWidth / 2) / v.k, y = v.y + (py - el.clientHeight / 2) / v.k
    let best: TreeNode | null = null, dist = Infinity
    for (const n of nodes) {
      const d = Math.hypot(n.x - x, n.y - y)
      if (d < dist && d < Math.max(RADIUS[n.kind] * 1.1, 9 / v.k)) { best = n; dist = d }
    }
    setHover((h) => (best ? (h?.node === best ? h : { node: best, x: px, y: py }) : null))
  }
  const release = (e: React.PointerEvent) => pointers.current.delete(e.pointerId)

  return (
    <div className="tree" ref={box} style={{ height }}>
      <canvas ref={canvas} role="img" aria-label={label}
        onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.setPointerCapture(e.pointerId); pointers.current.set(e.pointerId, { x: e.clientX - r.left, y: e.clientY - r.top }); }}
        onPointerMove={move} onPointerUp={release} onPointerCancel={release} onPointerLeave={() => setHover(null)} />
      <div className="tree-tools">
        <button onClick={() => zoom(1.5)} aria-label="Zoom in">+</button>
        <button onClick={() => zoom(1 / 1.5)} aria-label="Zoom out">−</button>
        <button onClick={() => fit(ascendancy ? undefined : marks.keys())}>Fit build</button>
        {!ascendancy && <button onClick={() => fit()}>Whole tree</button>}
      </div>
      {found && <p className="tree-found" role="status">{found.size === 1 ? '1 node matches' : `${found.size} nodes match`}</p>}
      {hover && (
        <div className="tip" style={{ left: `min(${hover.x + 16}px, calc(100% - 290px))`, ...(hover.y > (canvas.current?.clientHeight ?? 0) / 2 ? { bottom: `calc(100% - ${hover.y - 12}px)` } : { top: hover.y + 16 }) }}>
          <strong>{hover.node.name}</strong>
          {marks.get(hover.node.id) && <span className="tip-mark" style={{ color: marks.get(hover.node.id)!.color }}>{marks.get(hover.node.id)!.label}{fresh?.has(hover.node.id) ? ', new in this stage' : ''}</span>}
          {hover.node.stats.map((s, i) => <span key={i}>{s}</span>)}
          {notes?.get(hover.node.id) && <em>{notes.get(hover.node.id)}</em>}
        </div>
      )}
    </div>
  )
}
