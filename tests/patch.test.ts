import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { freshness, guidePatch, KNOWN_VERSIONS } from '../shared/patch.ts'
import { buildTree, type RawTree } from '../shared/tree.ts'

const now = new Date('2026-12-24T12:00:00Z')
const check = (patch: string | null, updatedAt: string | null, name = 'Guide', versions = KNOWN_VERSIONS, at = now) => freshness({ name, patch, updatedAt }, versions, at)

describe('outdated guides', () => {
  it('trusts the guide’s patch tag, then its title', () => {
    expect(guidePatch({ name: '[0.4] Bow', patch: '1.0 CoW', updatedAt: null }, KNOWN_VERSIONS)).toEqual([1, 0])
    expect(guidePatch({ name: '[0.4] Bow', patch: null, updatedAt: null }, KNOWN_VERSIONS)).toEqual([0, 4])
    expect(guidePatch({ name: '0.5.4b league starter for 2.5 div', patch: null, updatedAt: null }, KNOWN_VERSIONS)).toEqual([0, 5])
    expect(guidePatch({ name: 'Bow for 2.5 div, 10.5 million DPS', patch: null, updatedAt: null }, KNOWN_VERSIONS)).toBeNull()
  })
  it('tells current, behind and outdated guides apart', () => {
    expect(check('1.0 CoW', '2026-12-24T00:30:52Z')?.level).toBe('current')
    expect(check('1.0 CoW', '2026-12-23T01:00:00Z')?.level).toBe('current')
    expect(check('1.0 CoW', '2026-12-15T00:00:00Z')).toMatchObject({ level: 'behind', label: 'Before 1.0.1' })
    expect(check('0.5 RotA', '2026-09-01T00:00:00Z')).toMatchObject({ level: 'old', text: 'Made for patch 0.5. The game has been on 1.0 since Dec 11, 2026.' })
    expect(check('0.5 RotA', '2026-12-20T00:00:00Z')?.level).toBe('maybe')
  })
  it('uses the date when a guide names no patch', () => {
    expect(check(null, '2026-12-10T00:00:00Z')).toMatchObject({ level: 'old', text: 'Last updated on Dec 10, 2026, before patch 1.0 came out on Dec 11, 2026.' })
    expect(check(null, '2026-12-24T00:00:00Z')?.level).toBe('current')
    expect(check(null, null)).toBeNull()
  })
  it('ignores patches that are not out yet, and notices them once they are', () => {
    const next = [...KNOWN_VERSIONS, { version: '1.1.0', date: '2027-04-02' }]
    expect(check('1.0 CoW', '2026-12-24T00:00:00Z', '', next)?.level).toBe('current')
    expect(check('1.0 CoW', '2026-12-24T00:00:00Z', '', next, new Date('2027-04-03T00:00:00Z'))?.level).toBe('old')
    expect(check('1.1', '2026-12-24T00:00:00Z', '', next)?.level).toBe('current')
  })
})

describe('tree pictures', () => {
  const read = (p: string) => JSON.parse(readFileSync(join(import.meta.dirname, '..', p), 'utf8'))
  const tree = buildTree(read('data/tree.json') as RawTree), art: Record<string, number[]> = read('client/public/tree-art.json')
  it('has a picture for every passive and every choice', () => {
    // Jewel sockets show their frame only.
    const lacking = [...tree.nodes.filter((n) => !['mastery', 'start', 'ascStart', 'jewel'].includes(n.kind)), ...Object.values(tree.options)].filter((n) => !art[n.icon])
    expect([...new Set(lacking.map((n) => `${n.name}: ${n.icon}`))]).toEqual([])
  })
  it('knows the frames of each kind, with a hole for the icon', () => {
    for (const f of ['PSSkillFrame', 'NotableFrameAllocated', 'KeystoneFrameUnallocated', 'Martial ArtistFrameLargeAllocated']) {
      const [, , , , hole, edge] = art[f]
      expect(hole).toBeGreaterThan(0.3); expect(edge).toBeGreaterThan(hole); expect(edge).toBeLessThanOrEqual(1)
    }
    for (const f of ['JewelFrameAllocated', 'JewelFrameUnallocated']) expect(art[f][5]).toBeGreaterThan(0.5)
  })
})
