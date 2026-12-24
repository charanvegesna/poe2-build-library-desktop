import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, HOST, ORIGIN } from '../server/app.ts'
import { Store } from '../server/db.ts'
import { load } from './fixtures.ts'

const headers = { host: HOST, origin: ORIGIN }
const dataDir = join(import.meta.dirname, '../data')
let store: Store, app: ReturnType<typeof createApp>, fetcher: ReturnType<typeof vi.fn>
beforeEach(() => { store = new Store(':memory:'); fetcher = vi.fn(); app = createApp(store, { dataDir, fetcher: fetcher as never }) })
afterEach(async () => { await app.close(); store.close() })
const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object, h: object = headers) => app.inject({ method, url, payload, headers: h as never })

describe('library', () => {
  it('imports once, then recognizes the same guide', async () => {
    expect((await call('POST', '/api/import', load('druid'))).json()).toMatchObject({ id: 1, status: 'created' })
    const again = load('druid'); again.doc.version = 999; again.doc.updatedAt = '2026-12-20T00:00:00Z'
    expect((await call('POST', '/api/import', again)).json()).toMatchObject({ id: 1, status: 'unchanged' })
    const [b] = (await call('GET', '/api/builds')).json()
    expect(b).toMatchObject({ snapshotCount: 1, hasUnseenChanges: false, updatedAt: '2026-12-20T00:00:00Z' })
  })
  it('stores a snapshot when the guide changes and keeps personal data', async () => {
    await call('POST', '/api/import', load('gemling'))
    await call('PUT', '/api/builds/1/notes', { body: 'mine' })
    await call('PUT', '/api/builds/1/progress', { stageId: null, level: 12, done: ['gem:x'] })
    const next = load('gemling'); next.doc.data.buildVariants.values[0].passiveTree.mainTree.selectedSlugs.pop()
    expect((await call('POST', '/api/import', next)).json()).toMatchObject({ id: 1, status: 'updated' })
    const d = (await call('GET', '/api/builds/1')).json()
    expect(d).toMatchObject({ notes: 'mine', progress: { level: 12, done: ['gem:x'] }, summary: { hasUnseenChanges: true, snapshotCount: 2 } })
    const diff = (await call('GET', `/api/builds/1/diff?from=${d.snapshots[1].id}&to=${d.snapshots[0].id}`)).json()
    expect(diff).toHaveLength(1)
    await call('POST', '/api/builds/1/seen')
    expect((await call('GET', '/api/builds')).json()[0].hasUnseenChanges).toBe(false)
  })
  it('rejects a changed page format without touching saved builds', async () => {
    await call('POST', '/api/import', load('druid'))
    const bad = load('druid'); bad.doc.data.buildVariants = {}
    expect((await call('POST', '/api/import', bad)).statusCode).toBe(422)
    expect((await call('POST', '/api/import', { url: bad.url, doc: { id: 'x' } })).json().error).toMatch(/page format/)
    expect((await call('GET', '/api/builds')).json()).toHaveLength(1)
  })
  it('removes a build with everything attached', async () => {
    await call('POST', '/api/import', load('druid')); await call('PUT', '/api/builds/1/notes', { body: 'x' })
    expect((await call('DELETE', '/api/builds/1')).statusCode).toBe(200)
    expect((await call('GET', '/api/builds')).json()).toEqual([]); expect(store.notes(1)).toBe('')
  })
})

describe('access', () => {
  it('refuses other sites, other hosts and writes without an origin', async () => {
    expect((await call('GET', '/api/builds', undefined, { ...headers, origin: 'https://evil.com' })).statusCode).toBe(403)
    expect((await call('GET', '/api/builds', undefined, { host: 'evil.com' })).statusCode).toBe(403)
    expect((await call('DELETE', '/api/builds/1', undefined, { host: headers.host })).statusCode).toBe(403)
  })
})

describe('game versions', () => {
  it('reads the wiki’s list, ignores hotfix letters and nonsense, and works without the wiki', async () => {
    fetcher.mockRejectedValueOnce(new Error('offline'))
    expect((await call('GET', '/api/game')).json()[0]).toEqual({ version: '1.0.1', date: '2026-12-23' })
    fetcher.mockImplementation(async () => new Response(JSON.stringify({ cargoquery: [{ title: { version: '1.1.0', date: '2027-04-02 00:00:00' } }, { title: { version: '1.0.2b', date: '2027-01-05 00:00:00' } }, { title: { version: '9.9.9', date: null } }] }), { headers: { 'content-type': 'application/json' } }))
    const r = (await call('GET', '/api/game')).json()
    expect(r.slice(0, 2).map((v: { version: string }) => v.version)).toEqual(['1.1.0', '1.0.1'])
  })
  it('lists the patch each guide is tagged with, also for guides without one', async () => {
    const druid = load('druid'), other = load('gemling')
    druid.doc.tags.data.push({ groupSlug: 'patch', name: '1.0 CoW', slug: '1-0-cow', imageUrl: null })
    await call('POST', '/api/import', druid); await call('POST', '/api/import', other)
    expect((await call('GET', '/api/builds')).json().map((b: { patch: string | null }) => b.patch).sort()).toEqual(['1.0 CoW', null])
  })
})

describe('my gear', () => {
  it('saves gear next to progress, still accepts old progress, and refuses nonsense', async () => {
    await call('POST', '/api/import', load('druid'))
    const old = { stageId: null, level: 12, done: [] }
    expect((await call('PUT', '/api/builds/1/progress', old)).statusCode).toBe(200)
    expect((await call('GET', '/api/builds/1')).json().progress).toEqual(old)
    const full = { ...old, act: 3, gear: { boots: 'Rarity: Rare' }, attributes: { str: 10, dex: null, int: null }, resist: { picks: { boots: 'mine' }, tries: {}, passives: true, set: 'set1', extra: { fire: 5, cold: 0, lightning: 0, chaos: 0 } } }
    expect((await call('PUT', '/api/builds/1/progress', full)).statusCode).toBe(200)
    expect((await call('GET', '/api/builds/1')).json().progress).toEqual(full)
    for (const bad of [{ ...full, act: 9 }, { ...full, gear: { boots: 'x'.repeat(9000) } }, { ...full, resist: { ...full.resist, picks: { boots: 'other' } } }]) expect((await call('PUT', '/api/builds/1/progress', bad)).statusCode).toBe(400)
  })
  it('serves the item data', async () => {
    const r = await call('GET', '/api/items')
    expect(r.statusCode).toBe(200)
    expect(r.json().bases.length).toBeGreaterThan(1000)
  })
})

describe('wiki', () => {
  const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { 'content-type': 'application/json' } })
  it('merges item and page results, exact match first, and caches', async () => {
    fetcher.mockImplementation(async (u: string) => u.includes('cargoquery')
      ? json({ cargoquery: [{ title: { page: 'Big Headhunter', name: 'x', class: 'Belt' } }, { title: { page: 'Headhunter', name: 'Headhunter', class: 'Belt', rarity: 'Unique', icon: 'File:H.png' } }] })
      : json({ query: { search: [{ title: 'Headhunter' }, { title: 'Belt' }] } }))
    const r = (await call('GET', '/api/wiki/search?q=headhunter')).json()
    expect(r.map((x: any) => x.title)).toEqual(['Headhunter', 'Big Headhunter', 'Belt'])
    await call('GET', '/api/wiki/search?q=headhunter')
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it('fills in item details with one request and turns wiki markup into text', async () => {
    const row = (t: object) => ({ title: { class: 'Belt', base: null, level: '1', str: null, dex: null, int: null, implicit: null, explicit: null, ...t } })
    fetcher.mockImplementation(async () => new Response(JSON.stringify({ cargoquery: [
      row({ page: 'Ryslatha&#039;s Coil (old)', name: 'Ryslatha&#039;s Coil', level: '99' }),
      row({ page: 'Ryslatha&#039;s Coil', name: 'Ryslatha&#039;s Coil', base: 'Ornate Belt', level: '31', implicit: 'Has (1-2) [[Charm]] Slots', explicit: '10% more [[Attack|Attacks]]&lt;br&gt;&lt;i&gt;+5&lt;/i&gt; to [[Life]]' }),
      row({ page: 'Gothic Quarterstaff', name: 'Gothic Quarterstaff', class: 'Quarterstaff', level: '11', str: '0', dex: '18', int: '9' }),
    ] }), { headers: { 'content-type': 'application/json' } }))
    const url = `/api/wiki/items?names=${encodeURIComponent('Gothic Quarterstaff|Ryslatha\'s Coil|x" OR 1=1')}`
    const r = (await call('GET', url)).json()
    expect(r["Ryslatha's Coil"]).toEqual({ itemClass: 'Belt', base: 'Ornate Belt', requires: ['Level 31'], implicit: ['Has (1-2) Charm Slots'], explicit: ['10% more Attacks', '+5 to Life'] })
    expect(r['Gothic Quarterstaff'].requires).toEqual(['Level 11', '9 Int', '18 Dex'])
    expect(new URL(String(fetcher.mock.calls[0][0])).searchParams.get('where')).toBe(`items.name IN ("Gothic Quarterstaff","Ryslatha's Coil","x OR 1=1")`)
    await call('GET', url)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect((await call('GET', '/api/wiki/items?names=')).json()).toEqual({})
  })
  it('finds pictures with one request, keeps them, and remembers what is missing', async () => {
    const at = 'https://www.poe2wiki.net/images/a/ab/Iron_Ring_inventory_icon.png'
    fetcher.mockImplementation(async (u: string) => u.includes('api.php')
      ? json({ query: { pages: { 1: { title: 'File:Iron Ring inventory icon.png', imageinfo: [{ url: at }] }, '-1': { title: 'File:Nope inventory icon.png', missing: '' } } } })
      : new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } }))
    const url = `/api/wiki/icons?names=${encodeURIComponent('Iron Ring|Nope')}`, r = (await call('GET', url)).json()
    expect(r).toEqual({ 'Iron Ring': `/api/wiki/image?path=${encodeURIComponent('/images/a/ab/Iron_Ring_inventory_icon.png')}` })
    expect((await call('GET', url)).json()).toEqual(r)
    expect(fetcher).toHaveBeenCalledTimes(1)
    for (let i = 0; i < 2; i++) expect((await call('GET', r['Iron Ring'])).rawPayload).toEqual(Buffer.from([1, 2, 3]))
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it('stops asking for a while when the wiki limits requests', async () => {
    fetcher.mockImplementation(async () => new Response('slow down', { status: 429 }))
    const r = await call('GET', '/api/wiki/page?title=Headhunter')
    expect([r.statusCode, r.json().error]).toEqual([502, expect.stringMatching(/limiting requests/)])
    expect((await call('GET', '/api/wiki/search?q=belt')).statusCode).toBe(502)
    expect((await call('GET', '/api/wiki/icons?names=Belt')).json()).toEqual({})
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
  it('explains when the wiki is down', async () => {
    fetcher.mockRejectedValue(new Error('offline'))
    const r = await call('GET', '/api/wiki/page?title=Headhunter')
    expect([r.statusCode, r.json().error]).toEqual([502, expect.stringMatching(/could not be reached/)])
  })
  it('cannot be used to fetch other addresses', async () => {
    for (const p of ['https://evil.com/a.png', '//evil.com/a.png', '/images/../secret', '/w/api.php'])
      expect((await call('GET', `/api/wiki/image?path=${encodeURIComponent(p)}`)).statusCode).toBe(400)
    expect(fetcher).not.toHaveBeenCalled()
  })
})
