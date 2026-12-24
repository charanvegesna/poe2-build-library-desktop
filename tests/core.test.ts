import { describe, expect, it } from 'vitest'
import { diffBuilds } from '../shared/diff.ts'
import { GuideFormatError, normalize, readableAffix, richText, titleize } from '../shared/normalize.ts'
import { orderStages, stageForLevel, stageLevels, stageNeeds, withoutStarts } from '../shared/plan.ts'
import { buildTree, cleanStat } from '../shared/tree.ts'
import type { Build } from '../shared/types.ts'
import { parseBuildUrl, safeUrl } from '../shared/url.ts'
import { load, OLD_NODES, para, rawTree } from './fixtures.ts'

const tree = buildTree(rawTree)

describe('build links', () => {
  it.each([
    ['https://mobalytics.gg/poe-2/builds/a-b', 'https://mobalytics.gg/poe-2/builds/a-b'],
    ['mobalytics.gg/poe-2/builds/a-b/?ws=1#x', 'https://mobalytics.gg/poe-2/builds/a-b'],
    ['https://www.mobalytics.gg/poe-2/profile/someone/builds/x', 'https://mobalytics.gg/poe-2/profile/someone/builds/x'],
  ])('accepts %s', (a, b) => expect(parseBuildUrl(a)).toBe(b))
  it.each(['', 'hello', 'http://mobalytics.gg/poe-2/builds/a', 'https://mobalytics.gg.evil.com/poe-2/builds/a', 'https://evil.com/poe-2/builds/a',
    'https://mobalytics.gg/poe-2/builds', 'https://mobalytics.gg/lol/builds/a', 'https://mobalytics.gg@evil.com/poe-2/builds/a', 'https://mobalytics.gg/poe-2/builds/a/../../x/y'])(
    'rejects %s', (a) => expect(parseBuildUrl(a)).toBeNull())
  it('drops unsafe link schemes', () => { expect(safeUrl('javascript:alert(1)')).toBeNull(); expect(safeUrl('/poe-2/x')).toBe('https://mobalytics.gg/poe-2/x') })
})

describe('normalize', () => {
  const druid = normalize(load('druid')), gemling = normalize(load('gemling'))
  it('reads the header', () => {
    expect(druid).toMatchObject({ className: 'Druid', ascendancy: 'Oracle', revision: 155, updatedAt: '2026-12-14T09:06:11Z', warnings: [] })
    expect(gemling).toMatchObject({ author: { name: 'Another Example' }, className: 'Mercenary', warnings: [] })
  })
  it('keeps stages in the order the author shows', () => {
    expect(druid.stages.map((s) => s.title)).toEqual(['ACT 1', 'ACT 2', 'Endgame'])
    expect(druid.stages.map((s) => s.tree.main.length)).toEqual([22, 40, 63])
    expect(gemling.stages.map((s) => s.gems.length)).toEqual([6, 8, 12])
  })
  it('reads two-handed weapons, item states and chakra runes, and drops Path of Building markup', () => {
    const f = load('druid'), eq = f.doc.data.buildVariants.values[0].equipment
    eq.helmet.commonItem.modifiers = ['Corrupted']
    eq.helmet.commonItem.explicitDescriptions = [{ description: '{tags:defences}{range:0.5}(20-30)% increased Armour', modifiers: null, mustHave: true }]
    eq.chakras = [{ slug: 'iron-rune', iconUrl: null }, { slug: 'body-rune', iconUrl: null }]
    const gear = normalize(f).stages.find((s) => s.gear.some((g) => g.slot === 'chakra1'))!.gear
    const at = (slot: string) => gear.find((g) => g.slot === slot)!.item
    expect(at('mainHand.set1').twoHanded).toBe(true)
    expect(at('helmet')).toMatchObject({ twoHanded: false, flags: ['Corrupted'], mods: [{ text: '(20-30)% increased Armour', must: true }] })
    expect(gear.filter((g) => g.slot.startsWith('chakra')).map((g) => `${g.label}: ${g.item.name}`)).toEqual(['Chakra 1: Iron Rune', 'Chakra 2: Body Rune'])
  })
  it('reads notes, gear, jewels, atlas and quests', () => {
    expect(richText(druid.stages[0].gemNotes).length).toBeGreaterThan(20)
    expect(druid.stages[2].gear.some((g) => g.slot === 'mainHand.set1')).toBe(true)
    expect(druid.stages[2].jewels[0]).toMatchObject({ slug: 'sapphire', node: null })
    expect(druid.stages[2].atlas[0]).toMatchObject({ key: 'mainTree' })
    expect(druid.stages[2].atlas).toHaveLength(2)
    expect(gemling.stages[2].atlas).toEqual([])
    expect(druid.quests.map((q) => q.act)).toEqual(['Act 1', 'Act 1', 'Act 2'])
    expect(gemling.pobCode).toContain('pobb.in')
  })
  it('sorts text into sections and ignores leftovers that are not on the page', () => {
    expect(druid.sections.map((s) => s.title)).toEqual(['Build Overview', 'Strengths', 'Weaknesses', 'How it Plays'])
    expect(gemling.sections.map((s) => s.kind)).toEqual(['overview', 'strengths', 'weaknesses'])
  })
  it('shows the author changelog once it has text', () => {
    const f = load('gemling')
    f.doc.content.find((w: any) => w.data.title === 'Changelog').data.simplifiedContent.value = para('1.0 update')
    expect(normalize(f).sections.at(-1)).toMatchObject({ kind: 'changelog', title: 'Changelog' })
  })
  it('keeps unknown widgets', () => {
    const f = load('gemling')
    f.doc.content.push({ __typename: 'NgfDocumentBrandNewThing', id: 'x', data: { title: 'Surprise', stuff: { value: para('hello') } } })
    f.doc.data.childrenIds.push('x')
    expect(normalize(f).sections.at(-1)).toMatchObject({ kind: 'other', title: 'Surprise' })
  })
  it('refuses a document without a build', () => {
    expect(() => normalize({ url: '', doc: { id: 'x' } })).toThrow(GuideFormatError)
    const f = load('gemling'); f.doc.data.buildVariants = { values: [] }
    expect(() => normalize(f)).toThrow(GuideFormatError)
  })
  it('survives missing pieces', () => {
    const f = load('gemling'); for (const v of f.doc.data.buildVariants.values) { v.skillGems = null; v.equipment = null; v.passiveTree = null }
    expect(normalize(f).stages[0]).toMatchObject({ gems: [], gear: [], jewels: [] })
  })
  it('makes slugs readable', () => { expect(titleize('burgeon-ii')).toBe('Burgeon II'); expect(readableAffix('IncreasedLife1')).toBe('Increased Life (tier 1)') })
})

describe('diff', () => {
  it('finds nothing between identical guides', () => expect(diffBuilds(normalize(load('druid')), normalize(load('druid')))).toEqual([]))
  it('reports what changed and where', () => {
    const f = load('gemling'), v = f.doc.data.buildVariants.values[0]
    const removed = v.passiveTree.mainTree.selectedSlugs.pop()
    v.skillGems.gems[0].subSkills = [{ gemSlug: 'brutality-i', gemType: 'SUPPORT' }]
    v.skillGems.gems.reverse()
    const groups = diffBuilds(normalize(load('gemling')), normalize(f))
    expect(groups.map((g) => [g.area, g.stage])).toEqual([['Passive tree', 'Act 1'], ['Skills', 'Act 1']])
    expect(groups[0].changes).toEqual([{ kind: 'removed', label: expect.any(String), nodeId: removed.replace('node-', '') }])
    expect(groups[1].changes.map((c) => c.kind)).toEqual(expect.arrayContaining(['added', 'reordered']))
  })
})

describe('tree', () => {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]))
  it('places nodes on their orbit', () => {
    expect(tree.nodes.length).toBeGreaterThan(5000)
    for (const [id, raw] of Object.entries(rawTree.nodes).slice(0, 400)) {
      const n = byId.get(id); if (!n) continue
      const g = rawTree.groups[raw.group - 1]!
      expect(Math.hypot(n.x - g.x, n.y - g.y)).toBeCloseTo(rawTree.constants.orbitRadii[raw.orbit], 0)
    }
  })
  it('ends every arc on its two nodes, the short way round', () => {
    for (const e of tree.edges) {
      if (!e.arc) continue
      const { cx, cy, r, a0, a1 } = e.arc
      const ends = [a0, a1].map((t) => [cx + r * Math.cos(t), cy + r * Math.sin(t)])
      const a = byId.get(e.a)!, b = byId.get(e.b)!
      const d = (p: number[], n: { x: number; y: number }) => Math.hypot(p[0] - n.x, p[1] - n.y)
      expect(Math.min(d(ends[0], a) + d(ends[1], b), d(ends[0], b) + d(ends[1], a))).toBeLessThan(1)
      expect((a1 - a0 + 4 * Math.PI) % (2 * Math.PI)).toBeLessThanOrEqual(Math.PI + 1e-6)
    }
  })
  it('recognizes guide nodes, choice options, and reports the rest as unknown', () => {
    const missing = (n: 'druid' | 'gemling') => normalize(load(n)).stages.flatMap((s) => [...s.tree.main, ...s.tree.ascendancy]).filter((id) => !byId.has(id) && !tree.options[id])
    expect(missing('gemling')).toEqual([])
    expect([...new Set(missing('druid'))].sort()).toEqual(OLD_NODES)
    expect(tree.options['63259']).toMatchObject({ node: '60287', name: 'Motoric Implants' })
  })
  it('cleans stat markup', () => expect(cleanStat('Hits [Poison|Poison] and [Bleed]')).toBe('Hits Poison and Bleed'))
  it('knows where each class starts', () => expect(tree.classes.filter((c) => !c.start)).toEqual([]))
})

describe('stages by level', () => {
  it.each([['Level 1-15 (Act 1)', [1, 15]], ['Lvl 16 to 50', [16, 50]], ['Level 75', [75, 75]], ['Level 65+', [65, 100]], ['ACT 2', null], ["End of Act 1", null]])(
    '%s', (t, r) => expect(stageLevels(t as string)).toEqual(r))
  it('finds the stage for a level, also when titles name acts or maps', () => {
    const build = { stages: ['Lvl 1-23', '23+ Unarmed', 'Act 3-6', 'Campaign End / Early Maps', 'Early Endgame', '20+ Divines'].map((title) => ({ title })) } as unknown as Build
    expect([12, 23, 32, 33, 64, 65, 90].map((l) => stageForLevel(build, l)?.title)).toEqual(['Lvl 1-23', '23+ Unarmed', '23+ Unarmed', 'Act 3-6', 'Act 3-6', 'Campaign End / Early Maps', 'Campaign End / Early Maps'])
  })
  it('lists each needed gem and item once', () => {
    const n = stageNeeds(normalize(load('gemling')).stages[2])
    expect(new Set(n.map((x) => x.key)).size).toBe(n.length)
    expect(n.some((x) => x.kind === 'gear') && n.some((x) => x.detail.startsWith('Support for'))).toBe(true)
  })
})

it('does not count free start nodes as passives', () => {
  const [act1] = withoutStarts(normalize(load('druid')), tree).stages
  expect([act1.tree.main.length, act1.tree.ascendancy]).toEqual([21, []])
})

describe('stage order', () => {
  const order = (titles: string[]) => orderStages(titles.map((title) => ({ title }))).map((s) => s.title)
  it('moves endgame setups listed first behind the leveling stages', () => {
    expect(order(['Fast Maps (Budget)', 'Fast Maps (Rich)', 'Lvl 1-20', 'Lvl 20-45', 'Lvl 45-65', 'Early Endgame', 'Endgame', 'Late Endgame', 'My Character']))
      .toEqual(['Lvl 1-20', 'Lvl 20-45', 'Lvl 45-65', 'Early Endgame', 'Endgame', 'Late Endgame', 'My Character', 'Fast Maps (Budget)', 'Fast Maps (Rich)'])
  })
  it.each([
    [['Level 1-15 (Act 1)', "End of Act 1", 'Level 16-50 (Act 2, 3, 4)', "End of Act 2", 'Level 51-65 (Act 5, 6)', "End of Act 6", 'Level 75']],
    [['ACT 1', 'ACT 2', 'ACT 3', 'ACT 4', 'Interludes', 'Endgame']],
    [['Campaign', 'Level 40', 'Endgame']],
    [['Budget', 'Expensive']],
  ])('leaves a sensible order alone: %j', (titles) => expect(order(titles)).toEqual(titles))
  it('sorts levels and acts that are out of order', () => {
    expect(order(['Level 65-90', 'Level 1-30', 'Level 30-65', 'Endgame'])).toEqual(['Level 1-30', 'Level 30-65', 'Level 65-90', 'Endgame'])
    expect(order(['Endgame', 'Act 2', 'Act 1'])).toEqual(['Act 1', 'Act 2', 'Endgame'])
  })
})
