/**
 * Invented guides in the shape Mobalytics uses. No real guide text is stored here.
 * They keep the oddities found in real pages: leftover widgets that are not on the page, nodes from an
 * older patch, an empty changelog, choices stored under their own id, and jewels without a socket.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { RawTree } from '../shared/tree.ts'

export const rawTree = JSON.parse(readFileSync(join(import.meta.dirname, '../data/tree.json'), 'utf8')) as RawTree
export const OLD_NODES = ['999001', '999002', '999003']
/** An implant choice offered by Gemling node 60287. */
export const CHOICE = '63259'

/** Real node ids in an order that is always connected, starting next to the given class or ascendancy start. */
function path(isStart: (n: RawTree['nodes'][string]) => boolean, asc: string | undefined, count: number) {
  const near = new Map<string, Set<string>>()
  const usable = (id: string) => rawTree.nodes[id] && !rawTree.nodes[id].isOnlyImage && rawTree.nodes[id].ascendancyName === asc
  const link = (a: string, b: string) => near.set(a, (near.get(a) ?? new Set()).add(b))
  for (const [id, n] of Object.entries(rawTree.nodes)) for (const c of n.connections) {
    if (usable(id) && usable(String(c.id))) { link(id, String(c.id)); link(String(c.id), id) }
  }
  const start = Object.keys(rawTree.nodes).find((id) => isStart(rawTree.nodes[id]))!
  const out = [start]
  for (let i = 0; i < out.length && out.length <= count; i++) for (const id of near.get(out[i]) ?? []) if (!out.includes(id)) out.push(id)
  return { start, ids: out.slice(1, count + 1) }
}
const slugs = (ids: string[]) => ({ selectedSlugs: ids.length ? ids.map((id) => `node-${id}`) : null })

export const para = (text: string) => ({ root: { type: 'root', version: 1, children: [{ type: 'paragraph', version: 1, children: [{ type: 'text', text, format: 0, version: 1 }] }] } })
const rich = (text: string | null) => ({ value: text === null ? null : para(text), charLimit: 1000, placeholder: '' })
const widget = (type: string, id: string, data: object) => ({ __typename: `NgfDocument${type}`, id, data })
const ICON = 'https://cdn.mobalytics.gg/assets/example.webp'
const TRADE = { url: 'https://pathofexile2.com/trade/search/poe2/Example' }

const gem = (slug: string, supports: string[], weaponSet: number | null = null) => ({
  activeSkill: { gemSlug: slug, name: null, iconURL: ICON, gemIconURL: ICON, level: null }, grantedByWeaponSet: null, weaponSet,
  subSkills: supports.map((s) => ({ gemSlug: s, iconURL: ICON, gemType: 'SUPPORT', parentActiveSkillGemSlug: slug })),
})
const item = (slug: string, name: string, itemClassSlug: string, mods: string[] = []) => ({
  commonItem: {
    slug, name, itemClassSlug, iconURL: ICON, isUnique: false, isImported: null, modifiers: null, requirements: null, poe2TradeRequest: TRADE,
    explicitDescriptions: mods.map((description) => ({ description, modifiers: [], mustHave: null })), stats: [{ name: 'Armour', value: '10' }],
    prefixes: [{ slug: 'IncreasedLife1', mustHave: false }], suffixes: [{ slug: '', mustHave: false }],
  },
  runes: null,
})
const SKILLS = ['volcano', 'entangle', 'frost-bomb', 'thunderstorm', 'contagion', 'flash-grenade', 'explosive-shot', 'herald-of-ash', 'wind-dancer', 'ghost-dance', 'mirage-archer', 'cluster-grenade']

interface Plan { id: string; title: string; passives: string[]; ascendancy: string[]; gems: number; endgame?: boolean }
function guide(o: {
  id: string; name: string; author: string; version: number; updatedAt: string; cls: string; asc: string
  plan: Plan[]; plays: string | null; pobCode: string | null; atlas: boolean; leftovers: boolean
}) {
  const shared = ['live', 'overview', 'strong', 'variants', 'quests', 'plays', 'log', 'comments', 'video']
  const content = [
    widget('CmSectionAuto1V1', 'root', { childrenIds: shared }),
    widget('LiveCharactersV1', 'live', { title: 'Live Seasonal Characters' }),
    widget('CmWidgetRichTextSimplifiedV2', 'overview', { title: 'Build Overview', simplifiedContent: rich('An invented build for testing.') }),
    widget('CmWidgetStrengthsAndWeaknessesV1', 'strong', { title: 'Strengths and Weaknesses', strengths: rich('Easy to read'), weaknesses: rich('Does not exist') }),
    widget('CmWidgetContentVariantsV1', 'variants', {
      title: 'Build Variants',
      childrenVariants: o.plan.map((s) => ({ id: s.id, title: s.title, description: rich(`Notes for ${s.title}.`), childrenIds: [`${s.id}-gear`, `${s.id}-gems`, `${s.id}-tree`] })),
    }),
    ...o.plan.flatMap((s) => [
      widget('Poe2DocumentUgWidgetEquipmentV1', `${s.id}-gear`, { title: 'Equipment', descriptionPoeEquipment: rich('Life first, then resistances.') }),
      widget('Poe2DocumentUgWidgetSkillGemsV1', `${s.id}-gems`, { title: 'Skill Gems', descriptionPoeSkillGems: rich('Upgrade the first skill before anything else.') }),
      widget('Poe2DocumentUgWidgetPassiveTreeV1', `${s.id}-tree`, { title: 'Passive Tree', descriptionPoe2PassiveTree: rich(null) }),
    ]),
    widget('Poe2DocumentUgWidgetQuestRewardsV1', 'quests', { title: 'Quest Rewards' }),
    widget('CmWidgetRichTextSimplifiedV2', 'plays', { title: 'How it Plays', simplifiedContent: rich(o.plays) }),
    widget('CmWidgetRichTextSimplifiedV2', 'log', { title: 'Changelog', simplifiedContent: rich(null) }),
    widget('CmWidgetCommentsV1', 'comments', { payload: 'x' }),
    widget('CmWidgetVideoV2', 'video', { title: 'Video Guide', videoUrl: 'https://youtu.be/example' }),
    ...(o.leftovers ? [widget('Poe2DocumentUgWidgetSkillGemsV1', 'old', { title: 'Skill Gems', descriptionPoeSkillGems: rich('Left over from an older guide.') })] : []),
  ]
  const values = o.plan.map((s) => ({
    id: s.id,
    equipment: {
      helmet: item('horned-crown', 'Horned Crown', 'helmet', ['+10 to maximum Life']), boots: item('straw-sandals', 'Straw Sandals', 'boots'), belt: null,
      mainHand: { set1: { ...item('voltaic-staff', 'Voltaic Staff', 'staff', ['20% increased Spell Damage']), blocksOffHand: true }, set2: null, set3: null },
      priorityList: [{ slug: 'voltaic-staff', name: 'Voltaic Staff', type: 'mainHand', iconURL: ICON, isExcluded: false, notes: null }],
    },
    skillGems: {
      gemRequirements: { str: 5, dex: 10, int: 35 },
      gems: SKILLS.slice(0, s.gems).map((g, i) => gem(g, ['burgeon-i', 'zenith-i'], i ? null : 1)),
      priorityGems: [{ gemSlug: 'burgeon-i', name: 'Burgeon I', gemType: 'SUPPORT', iconURL: ICON, description: null, parentActiveSkillGemSlug: 'volcano' }],
    },
    passiveTree: {
      mainTree: { ...slugs(s.passives), priorityList: [] }, set1Tree: slugs([]), set2Tree: slugs([]), set3Tree: null,
      ascendancyTree: { ...slugs(s.ascendancy), priorityList: null, masteries: null }, attributeNodes: [], choiceNodes: null, coins: null,
      jewels: s.endgame ? [{ jewelSlug: 'sapphire', nodeSlug: 'node-', isUnique: false, iconURL: ICON, prefixSlugs: ['IncreasedEnergyShieldPercent2'], suffixSlugs: [], poe2TradeRequest: TRADE }] : null,
    },
    atlasTree: s.endgame && o.atlas ? { breachTree: slugs(['102', '103']), mainTree: slugs(['100', '101']), ritualTree: null } : null,
  }))
  const reward = (n: number, act: string, text: string) => ({ quest: { slug: `q${n}`, name: `Quest ${n}`, act, area: `Area ${n}`, rewards: [] }, reward: { slug: `r${n}`, name: `Quest ${n}`, bakedDescription: text, modifiers: [text] } })
  return {
    url: `https://mobalytics.gg/poe-2/builds/${o.id}`,
    doc: {
      id: o.id, version: o.version, createdAt: '2026-01-01T00:00:00Z', firstPublishedAt: '2026-01-02T00:00:00Z', updatedAt: o.updatedAt, content,
      data: { name: o.name, childrenIds: ['root'], buildVariants: { values }, pobCode: o.pobCode, lootFilter: null, questRewards: { quests: [reward(1, 'Act 1', '+10% to Cold Resistance'), reward(2, 'Act 1', '+30 to Spirit'), reward(3, 'Act 2', '+5% to maximum Life')] } },
      tags: { data: [{ groupSlug: 'class', name: o.cls, slug: 'c', imageUrl: ICON }, { groupSlug: 'ascendancy', name: o.asc, slug: 'a', imageUrl: ICON }, { groupSlug: 'build-type', name: 'Starter', slug: 's', imageUrl: null }] },
      author: { name: o.author, links: [{ url: 'https://example.com/author', network: { id: 'twitch' } }] },
    } as any,
  }
}

const druidPath = path((n) => !!n.classesStart?.includes('Druid'), undefined, 60).ids
const oracle = path((n) => !!n.isAscendancyStart && n.ascendancyName === 'Oracle', 'Oracle', 4)
const mercenaryPath = path((n) => !!n.classesStart?.includes('Mercenary'), undefined, 60).ids
const gemlingPath = path((n) => !!n.isAscendancyStart && n.ascendancyName === 'Gemling Legionnaire', 'Gemling Legionnaire', 4).ids

const makers = {
  druid: () => guide({
    id: 'test-druid', name: 'Test Oracle', author: 'Example Author', version: 155, updatedAt: '2026-12-14T09:06:11Z', cls: 'Druid', asc: 'Oracle',
    plays: 'Cast things until they work.', pobCode: null, atlas: true, leftovers: true,
    plan: [
      // The free ascendancy start sits in the main list here, as it does in real guides.
      { id: '1', title: 'ACT 1', passives: [oracle.start, ...druidPath.slice(0, 21)], ascendancy: [], gems: 3 },
      { id: '2', title: 'ACT 2', passives: druidPath.slice(0, 40), ascendancy: [oracle.start, ...oracle.ids.slice(0, 2)], gems: 4 },
      { id: '3', title: 'Endgame', passives: [...druidPath, ...OLD_NODES], ascendancy: [oracle.start, ...oracle.ids], gems: 5, endgame: true },
    ],
  }),
  gemling: () => guide({
    id: 'test-gemling', name: 'Test Gemling', author: 'Another Example', version: 31, updatedAt: '2026-12-09T23:32:23Z', cls: 'Mercenary', asc: 'Gemling Legionnaire',
    plays: null, pobCode: 'https://pobb.in/example', atlas: false, leftovers: false,
    plan: [
      { id: 'a', title: 'Act 1', passives: mercenaryPath.slice(0, 20), ascendancy: [], gems: 6 },
      { id: 'b', title: 'Act 2', passives: mercenaryPath.slice(0, 40), ascendancy: gemlingPath.slice(0, 2), gems: 8 },
      { id: 'c', title: 'Endgame', passives: mercenaryPath, ascendancy: [...gemlingPath, CHOICE], gems: 12, endgame: true },
    ],
  }),
}
/** A fresh copy each time, so tests can edit it freely. */
export const load = (name: keyof typeof makers) => makers[name]()
