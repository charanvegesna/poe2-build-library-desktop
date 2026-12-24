import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, HOST, ORIGIN } from '../server/app.ts'
import { Store } from '../server/db.ts'
import { load } from './fixtures.ts'

const headers = { host: HOST, origin: ORIGIN }
const treeFile = join(import.meta.dirname, '../data/tree.json')
let store: Store, app: ReturnType<typeof createApp>, fetcher: ReturnType<typeof vi.fn>
beforeEach(() => { store = new Store(':memory:'); fetcher = vi.fn(); app = createApp(store, { treeFile, fetcher: fetcher as never }) })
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
