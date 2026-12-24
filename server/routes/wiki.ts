import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { KNOWN_VERSIONS, type GameVersion } from '../../shared/patch.ts'
import type { Store } from '../db.ts'

const WIKI = 'https://www.poe2wiki.net'
const API = `${WIKI}/w/api.php`
/** A plain client name. Never put personal details here. */
const HEADERS = { 'User-Agent': 'poe2-build-library/0.1 (local app)' }
const HOUR = 3600_000
const GAP_MS = 350

export interface WikiHit { title: string; itemClass: string | null; rarity: string | null; level: string | null; icon: string | null }

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' }
const decode = (s: string) => s.replace(/&(?:#(\d{1,6})|(\w+));/g, (all, n, name) => (n ? String.fromCodePoint(Number(n)) : ENTITY[name] ?? all))
/** Wiki markup such as "10% more [[Attack|Attacks]]&lt;br&gt;…" as plain lines. */
export const statLines = (text: unknown): string[] =>
  typeof text !== 'string' ? [] : decode(text).split(/<br\s*\/?>|\n/i)
    .map((l) => l.replace(/<[^>]*>/g, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/'{2,}/g, '').trim()).filter(Boolean)

class WikiDown extends Error {}
const PAUSE_MS = 5 * 60_000

export function wikiRoutes(app: FastifyInstance, store: Store, fetcher: typeof fetch = fetch) {
  // One request at a time with a small gap, so the app stays light on the wiki.
  let queue: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.then(fn, fn)
    queue = run.catch(() => {}).then(() => new Promise((r) => setTimeout(r, GAP_MS)))
    return run
  }

  // When the wiki says there were too many requests, ask nothing at all for a while.
  let pausedUntil = 0
  async function get(url: string, init: RequestInit = {}): Promise<Response> {
    if (Date.now() < pausedUntil) throw new WikiDown()
    const res = await fetcher(url, { headers: HEADERS, signal: AbortSignal.timeout(12_000), ...init })
    if (res.status === 429) { pausedUntil = Date.now() + Math.min(HOUR, Math.max(PAUSE_MS, Number(res.headers.get('retry-after')) * 1000 || 0)); throw new WikiDown() }
    return res
  }

  async function api(params: Record<string, string>, ttl: number): Promise<any> {
    const query = new URLSearchParams({ ...params, format: 'json' }).toString()
    const hit = store.cached(query)
    if (hit) return JSON.parse(hit)
    try {
      const body = await inTurn(async () => {
        const res = await get(`${API}?${query}`)
        if (!res.ok || !res.headers.get('content-type')?.includes('json')) throw new WikiDown()
        return res.text()
      })
      const json = JSON.parse(body)
      if (!json.error) store.cachePut(query, body, ttl)
      return json
    } catch {
      const stale = store.cached(query, true)
      if (stale) return JSON.parse(stale)
      throw new WikiDown()
    }
  }

  const DOWN = { get error() { return Date.now() < pausedUntil ? 'The PoE2 wiki is limiting requests right now. Try again in a few minutes.' : 'The PoE2 wiki could not be reached. Try again in a moment.' } }
  const icon = (file: unknown) =>
    typeof file === 'string' && file ? `/api/wiki/icon?file=${encodeURIComponent(file.replace(/^File:/, ''))}` : null

  app.get('/api/wiki/search', async (req, reply) => {
    const { q } = z.object({ q: z.string().trim().min(2).max(80) }).parse(req.query)
    // Quotes, wildcards and backslashes have meaning in the wiki's query language.
    const safe = q.replace(/["\\%_]/g, ' ').replace(/\s+/g, ' ').trim()
    if (!safe) return []
    try {
      const [items, pages] = await Promise.all([
        api({
          action: 'cargoquery', tables: 'items', limit: '30',
          fields: 'items._pageName=page,items.name=name,items.class=class,items.rarity=rarity,items.required_level=level,items.inventory_icon=icon',
          where: `items.name LIKE "%${safe}%" AND items.class != "Cosmetic Item"`,
        }, 24 * HOUR),
        api({ action: 'query', list: 'search', srsearch: safe, srlimit: '15', srprop: '' }, 24 * HOUR),
      ])
      const hits = new Map<string, WikiHit>()
      for (const { title: t } of items.cargoquery ?? []) {
        if (t.page && !hits.has(t.page)) hits.set(t.page, { title: t.page, itemClass: t.class ?? null, rarity: t.rarity ?? null, level: t.level ?? null, icon: icon(t.icon) })
      }
      for (const p of pages.query?.search ?? []) {
        if (!hits.has(p.title)) hits.set(p.title, { title: p.title, itemClass: null, rarity: null, level: null, icon: null })
      }
      const l = q.toLowerCase()
      const rank = (h: WikiHit) => { const t = h.title.toLowerCase(); return (t === l ? 0 : t.startsWith(l) ? 1 : t.includes(l) ? 2 : 3) + (h.itemClass ? 0 : 0.5) }
      return [...hits.values()].sort((a, b) => rank(a) - rank(b)).slice(0, 30)
    } catch (e) {
      if (e instanceof WikiDown) return reply.code(502).send(DOWN)
      throw e
    }
  })

  /** Details for a whole stage's items in one request, by exact name. */
  app.get('/api/wiki/items', async (req, reply) => {
    const { names } = z.object({ names: z.string().max(4000) }).parse(req.query)
    const wanted = [...new Set(names.split('|').map((n) => n.replace(/["\\]/g, '').trim()).filter((n) => n && n.length <= 80))].sort().slice(0, 50)
    if (!wanted.length) return {}
    try {
      const r = await api({
        action: 'cargoquery', tables: 'items', limit: '200',
        fields: 'items._pageName=page,items.name=name,items.class=class,items.base_item=base,items.required_level=level,items.required_strength=str,items.required_dexterity=dex,items.required_intelligence=int,items.implicit_stat_text=implicit,items.explicit_stat_text=explicit',
        where: `items.name IN (${wanted.map((n) => `"${n}"`).join(',')})`,
      }, 7 * 24 * HOUR)
      const out: Record<string, object> = {}
      for (const { title: t } of r.cargoquery ?? []) {
        const name = decode(String(t.name ?? ''))
        // Several items can share a name. The one with its own page under that name is the usual one.
        if (!name || (name in out && decode(String(t.page)) !== name)) continue
        const over = (v: unknown, least: number) => Number(v) > least
        out[name] = {
          itemClass: t.class ?? null, base: t.base ? decode(t.base) : null,
          requires: [over(t.level, 1) && `Level ${t.level}`, over(t.str, 0) && `${t.str} Str`, over(t.int, 0) && `${t.int} Int`, over(t.dex, 0) && `${t.dex} Dex`].filter(Boolean),
          implicit: statLines(t.implicit), explicit: statLines(t.explicit),
        }
      }
      return out
    } catch (e) {
      if (e instanceof WikiDown) return reply.code(502).send(DOWN)
      throw e
    }
  })

  /** Pictures for many items with one request. The wiki names the files after the items. */
  app.get('/api/wiki/icons', async (req) => {
    const { names } = z.object({ names: z.string().max(4000) }).parse(req.query)
    const wanted = [...new Set(names.split('|').map((n) => n.replace(/[\[\]{}<>#|]/g, '').trim()).filter((n) => n && n.length <= 80))].slice(0, 50)
    const known = new Map(wanted.flatMap((n) => { const hit = store.cached(`icon:${n}`); return hit ? [[n, JSON.parse(hit) as string | null]] : [] }))
    const ask = wanted.filter((n) => !known.has(n))
    if (ask.length) {
      try {
        const r = await api({ action: 'query', prop: 'imageinfo', iiprop: 'url', titles: ask.map((n) => `File:${n} inventory icon.png`).join('|') }, HOUR)
        const urls = new Map((Object.values(r.query?.pages ?? {}) as any[]).map((p) => [String(p.title).toLowerCase(), p.imageinfo?.[0]?.url]))
        for (const n of ask) {
          const url = urls.get(`file:${n} inventory icon.png`.toLowerCase()), path = typeof url === 'string' && url.startsWith(`${WIKI}/images/`) ? new URL(url).pathname : null
          known.set(n, path)
          store.cachePut(`icon:${n}`, JSON.stringify(path), (path ? 30 : 3) * 24 * HOUR)
        }
      } catch (e) { if (!(e instanceof WikiDown)) throw e } // pictures are optional
    }
    return Object.fromEntries([...known].flatMap(([n, path]) => (path ? [[n, `/api/wiki/image?path=${encodeURIComponent(path)}`]] : [])))
  })

  /** Released game versions, newest first, without letter hotfixes such as 1.0.0b. */
  app.get('/api/game', async () => {
    const all = new Map(KNOWN_VERSIONS.map((v) => [v.version, v.date]))
    try {
      const r = await api({
        action: 'cargoquery', tables: 'versions', fields: 'versions.version=version,versions.release_date=date',
        where: 'versions.version NOT RLIKE "[a-z]"', order_by: 'versions.release_date DESC', limit: '50',
      }, 12 * HOUR)
      for (const { title: t } of r.cargoquery ?? []) if (/^\d+\.\d+\.\d+$/.test(t.version) && /^\d{4}-\d\d-\d\d/.test(t.date)) all.set(t.version, t.date.slice(0, 10))
    } catch (e) { if (!(e instanceof WikiDown)) throw e } // the built-in list is good enough
    return [...all].map(([version, date]): GameVersion => ({ version, date })).sort((a, b) => b.date.localeCompare(a.date))
  })

  app.get('/api/wiki/page', async (req, reply) => {
    const { title } = z.object({ title: z.string().trim().min(1).max(200) }).parse(req.query)
    try {
      const r = await api({ action: 'parse', page: title, prop: 'text', redirects: '1', disableeditsection: '1', disabletoc: '1' }, 24 * HOUR)
      if (!r.parse) return reply.code(404).send({ error: `The wiki has no page called "${title}".` })
      return { title: r.parse.title, html: r.parse.text['*'], url: `${WIKI}/wiki/${encodeURIComponent(r.parse.title.replace(/ /g, '_'))}` }
    } catch (e) {
      if (e instanceof WikiDown) return reply.code(502).send(DOWN)
      throw e
    }
  })

  // Images go through here too, because the wiki's bot check applies to browsers.
  const images = new Map<string, { type: string; body: Buffer }>()
  async function image(path: string) {
    const hit = images.get(path)
    if (hit) return hit
    // Item pictures are small and shown often, so they are kept between sessions.
    const keep = /_inventory_icon\.\w+$/.test(path), saved = keep && store.cached(`image:${path}`)
    if (saved) { const s = JSON.parse(saved), out = { type: String(s.type), body: Buffer.from(s.body, 'base64') }; images.set(path, out); return out }
    const res = await get(`${WIKI}${path}`, { redirect: 'error' })
    const type = res.headers.get('content-type') ?? ''
    if (!res.ok || !/^image\/(png|jpeg|gif|webp)/.test(type)) return null
    const out = { type, body: Buffer.from(await res.arrayBuffer()) }
    if (images.size > 500) images.delete(images.keys().next().value!)
    images.set(path, out)
    if (keep && out.body.length < 200_000) store.cachePut(`image:${path}`, JSON.stringify({ type, body: out.body.toString('base64') }), 30 * 24 * HOUR)
    return out
  }
  app.get('/api/wiki/image', async (req, reply) => {
    const { path } = z.object({ path: z.string().regex(/^\/images\/[^?#\\]+$/) }).parse(req.query)
    if (path.includes('..')) return reply.code(400).send({ error: 'Bad path.' })
    const img = await image(path).catch(() => null)
    return img ? reply.header('cache-control', 'max-age=604800').type(img.type).send(img.body) : reply.code(404).send()
  })
  app.get('/api/wiki/icon', async (req, reply) => {
    const { file } = z.object({ file: z.string().min(1).max(200) }).parse(req.query)
    try {
      const r = await api({ action: 'query', prop: 'imageinfo', iiprop: 'url', titles: `File:${file}` }, 30 * 24 * HOUR)
      const url = (Object.values(r.query?.pages ?? {})[0] as any)?.imageinfo?.[0]?.url
      if (typeof url !== 'string' || !url.startsWith(`${WIKI}/images/`)) return reply.code(404).send()
      const img = await image(new URL(url).pathname)
      return img ? reply.header('cache-control', 'max-age=604800').type(img.type).send(img.body) : reply.code(404).send()
    } catch { return reply.code(404).send() }
  })
}
