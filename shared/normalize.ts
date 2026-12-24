import type {
  AtlasSection, Build, GearSlot, Gem, Item, Jewel, PriorityGem, PriorityNode, Rich, SectionKind, Stage, TextSection,
} from './types.ts'
import { orderStages } from './plan.ts'
import { safeUrl } from './url.ts'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const obj = (v: unknown): Obj => (isObj(v) ? v : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const objs = (v: unknown): Obj[] => arr(v).filter(isObj)
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const strs = (v: unknown): string[] => arr(v).filter((x): x is string => typeof x === 'string' && x !== '')
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export class GuideFormatError extends Error {}

const SMALL = new Set(['of', 'the', 'and', 'to', 'in', 'on', 'for', 'a'])
const ROMAN = /^(i|ii|iii|iv|v|vi)$/
/** "burgeon-i" -> "Burgeon I". Used only where the guide gives a slug but no name. */
export function titleize(slug: string): string {
  return slug.split(/[-_]/).filter(Boolean).map((w, i) =>
    ROMAN.test(w) ? w.toUpperCase() : i && SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1)).join(' ')
}
/** "IncreasedEnergyShieldPercent2" -> "Increased Energy Shield Percent (tier 2)" */
export function readableAffix(id: string): string {
  const m = /^(.*?)(\d*)$/.exec(id)!
  const words = m[1].replace(/_+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim()
  return m[2] ? `${words} (tier ${m[2]})` : words
}
const nodeId = (slug: string): string => slug.replace(/^node-/, '')
const nodeIds = (v: unknown): string[] => [...new Set(strs(obj(v).selectedSlugs).map(nodeId).filter(Boolean))]

// ---------- rich text ----------
function richNode(n: Obj): Rich[] {
  const kids = () => objs(n.children).flatMap(richNode)
  switch (n.type) {
    case 'text': {
      if (typeof n.text !== 'string' || !n.text) return []
      const f = num(n.format) ?? 0
      const out: Rich = { t: 'text', text: n.text }
      if (f & 1) out.bold = true
      if (f & 2) out.italic = true
      if (f & 4) out.strike = true
      if (f & 8) out.underline = true
      return [out]
    }
    case 'tab': return [{ t: 'text', text: ' ' }]
    case 'linebreak': return [{ t: 'br' }]
    case 'static-data-widget': {
      const label = str(n.label) ?? (str(n.id) ? titleize(String(n.id)) : null)
      return label ? [{ t: 'ref', label, id: str(n.id) ?? '', group: str(n.groupId) ?? '', icon: safeUrl(n.icon) }] : []
    }
    case 'link': case 'autolink': {
      const url = safeUrl(n.url)
      return url ? [{ t: 'link', url, kids: kids() }] : kids()
    }
    case 'heading': return [{ t: 'h', level: Number(/\d/.exec(String(n.tag))?.[0] ?? 3), kids: kids() }]
    case 'paragraph': { const k = kids(); return k.length ? [{ t: 'p', kids: k }] : [] }
    case 'quote': return [{ t: 'quote', kids: kids() }]
    case 'list': return [{ t: n.tag === 'ol' || n.listType === 'number' ? 'ol' : 'ul', kids: kids() }]
    case 'listitem': return [{ t: 'li', kids: kids() }]
    // Unknown node types keep their text rather than vanishing.
    default: return kids()
  }
}
/** Accepts `{value:{root}}`, `{root}` or null. */
export function rich(v: unknown): Rich[] {
  const o = obj(v)
  const root = obj(isObj(o.value) ? o.value.root : o.root)
  return objs(root.children).flatMap(richNode)
}
export function richText(nodes: Rich[]): string {
  return nodes.map((n): string => {
    switch (n.t) {
      case 'text': return n.text
      case 'br': return '\n'
      case 'ref': return n.label
      case 'link': return richText(n.kids)
      default: return `${richText(n.kids)}\n`
    }
  }).join('')
}

// ---------- gear ----------
const SLOT_LABELS: Record<string, string> = {
  mainHand: 'Main hand', offHand: 'Off hand', helmet: 'Helmet', body: 'Body armour', gloves: 'Gloves', boots: 'Boots',
  amulet: 'Amulet', leftRing: 'Left ring', rightRing: 'Right ring', extraRing: 'Extra ring', belt: 'Belt',
  flask1: 'Life flask', flask2: 'Mana flask',
}
const SLOT_ORDER = Object.keys(SLOT_LABELS)
export const slotLabel = (k: string) =>
  SLOT_LABELS[k] ?? titleize(k.replace(/([a-z])([A-Z0-9])/g, '$1-$2').toLowerCase())

/** Guides made with Path of Building can carry its markup: "{tags:defences}{range:0.5}+10 to Armour". */
const plain = (text: string) => text.replace(/\{[^{}]*\}/g, '').trim()

function item(holder: Obj): Item | null {
  const c = obj(holder.commonItem)
  const slug = str(c.slug)
  const name = str(c.name) ?? (slug ? titleize(slug) : null)
  if (!name) return null
  const pairs = (v: unknown) => objs(v).map((s) => ({ name: str(s.name) ?? '', value: str(s.value) ?? '' })).filter((s) => s.name)
  return {
    slug: slug ?? name, name, icon: safeUrl(c.iconURL), itemClass: str(c.itemClassSlug), unique: c.isUnique === true,
    mods: objs(c.explicitDescriptions).flatMap((d) => {
      const text = plain(str(d.description) ?? '')
      return text ? [{ text, must: d.mustHave === true, tags: strs(d.modifiers) }] : []
    }),
    affixes: [...objs(c.prefixes), ...objs(c.suffixes)].flatMap((a) => str(a.slug) ?? []),
    stats: pairs(c.stats), requirements: pairs(c.requirements),
    runes: objs(holder.runes).flatMap((r) => {
      const s = str(r.slug)
      return s ? [{ slug: s, name: titleize(s), icon: safeUrl(r.iconUrl) }] : []
    }),
    anointment: str(obj(holder.anointment).slug),
    tradeUrl: safeUrl(obj(c.poe2TradeRequest).url), twoHanded: holder.blocksOffHand === true, flags: strs(c.modifiers),
  }
}
function gear(equipment: unknown): GearSlot[] {
  const out: GearSlot[] = []
  for (const [slot, v] of Object.entries(obj(equipment))) {
    // Martial Artists socket runes into their chakras. These are stored as a plain list of runes.
    if (slot === 'chakras') {
      objs(v).forEach((r, i) => {
        const it = item({ commonItem: { slug: r.slug, iconURL: r.iconUrl, itemClassSlug: 'rune' } })
        if (it) out.push({ slot: `chakra${i + 1}`, label: `Chakra ${i + 1}`, item: it })
      })
    }
    if (!isObj(v)) continue
    const direct = item(v)
    if (direct) out.push({ slot, label: slotLabel(slot), item: direct })
    for (const set of ['set1', 'set2', 'set3']) {
      const it = isObj(v[set]) ? item(v[set]) : null
      if (it) out.push({ slot: `${slot}.${set}`, label: `${slotLabel(slot)} · set ${set.slice(3)}`, item: it })
    }
  }
  const rank = (s: string) => { const i = SLOT_ORDER.indexOf(s.split('.')[0]); return i < 0 ? 99 : i }
  return out.sort((a, b) => rank(a.slot) - rank(b.slot) || a.slot.localeCompare(b.slot))
}

// ---------- gems, tree ----------
function weaponSet(v: unknown): number | null {
  if (typeof v === 'number') return v
  const m = /\d/.exec(typeof v === 'string' ? v : '')
  return m ? Number(m[0]) : null
}
function gems(skillGems: Obj): { gems: Gem[]; priorityGems: PriorityGem[] } {
  const names = new Map<string, string>()
  for (const g of objs(skillGems.priorityGems)) {
    const s = str(g.gemSlug), n = str(g.name)
    if (s && n) names.set(s, n)
  }
  const nameOf = (slug: string, given: unknown) => str(given) ?? names.get(slug) ?? titleize(slug)
  return {
    gems: objs(skillGems.gems).flatMap((g): Gem[] => {
      const a = obj(g.activeSkill), slug = str(a.gemSlug)
      if (!slug) return []
      return [{
        slug, name: nameOf(slug, a.name), icon: safeUrl(a.iconURL) ?? safeUrl(a.gemIconURL),
        level: num(a.level), weaponSet: weaponSet(g.weaponSet),
        supports: objs(g.subSkills).flatMap((s) => {
          const ss = str(s.gemSlug)
          return ss ? [{ slug: ss, name: nameOf(ss, s.name), icon: safeUrl(s.iconURL), type: str(s.gemType) ?? 'SUPPORT' }] : []
        }),
      }]
    }),
    priorityGems: objs(skillGems.priorityGems).flatMap((g): PriorityGem[] => {
      const slug = str(g.gemSlug)
      return slug ? [{
        slug, name: nameOf(slug, g.name), icon: safeUrl(g.iconURL), type: str(g.gemType) ?? '',
        parent: str(g.parentActiveSkillGemSlug), note: str(g.description),
      }] : []
    }),
  }
}
const priorityNodes = (tree: unknown): PriorityNode[] =>
  objs(obj(tree).priorityList).flatMap((p) => {
    const s = str(p.slug)
    return s ? [{ id: nodeId(s), name: str(p.name) ?? nodeId(s), type: str(p.type) ?? '' }] : []
  })
const jewels = (v: unknown): Jewel[] => objs(v).flatMap((j) => {
  const slug = str(j.jewelSlug)
  return slug ? [{
    slug, name: titleize(slug), icon: safeUrl(j.iconURL), unique: j.isUnique === true,
    node: nodeId(str(j.nodeSlug) ?? '') || null,
    affixes: [...strs(j.prefixSlugs), ...strs(j.suffixSlugs)], tradeUrl: safeUrl(obj(j.poe2TradeRequest).url),
  }] : []
})
function atlas(v: unknown): AtlasSection[] {
  return Object.entries(obj(v)).flatMap(([key, t]) => {
    const nodes = nodeIds(t)
    const label = key === 'mainTree' ? 'Main atlas' : slotLabel(key.replace(/Tree$/, ''))
    return nodes.length ? [{ key, label, nodes }] : []
  }).sort((a, b) => Number(b.key === 'mainTree') - Number(a.key === 'mainTree'))
}

// ---------- widgets ----------
const typeOf = (w: Obj) => String(w.__typename ?? '')
/** Widgets that are site chrome, or whose content is read from elsewhere in the document. */
const IGNORED = /Section|WidgetHeader|PromoBanner|Comments|TableOfContent|Discovery|ImportCharacter|LiveCharacters|Tracking|BuildPlannerExport|ContentVariants|PoBImport|LootFilter|WidgetVideo/

/** Every rich-text field in a widget, whatever it is called. */
function widgetTexts(data: Obj): Rich[] {
  return Object.values(data).flatMap((v) => (isObj(v) ? rich(v) : []))
}
function sectionKind(title: string): SectionKind {
  if (/change\s*-?log|patch notes|update/i.test(title)) return 'changelog'
  if (/overview|introduction|about/i.test(title)) return 'overview'
  if (/play|scal|works|rotation|gameplay|mechanic|how to/i.test(title)) return 'plays'
  return 'other'
}

export interface Capture { url: string; doc: unknown }

/** Turns a captured Mobalytics document into our own format. Throws only if there is no usable build. */
export function normalize(capture: Capture): Build {
  const doc = obj(capture.doc), data = obj(doc.data)
  const docId = str(doc.id), name = str(data.name)
  if (!docId || !name) throw new GuideFormatError('The page did not contain a build with an id and a name.')
  const variants = objs(obj(data.buildVariants).values)
  if (!variants.length) throw new GuideFormatError('The guide has no build stages the app can read.')

  const warnings: string[] = []
  const attempt = <T>(what: string, fallback: T, fn: () => T): T => {
    try { return fn() } catch (e) { warnings.push(`${what}: ${(e as Error).message}`); return fallback }
  }

  const widgets = new Map(objs(doc.content).map((w) => [String(w.id), w]))
  const inStage = new Set<string>()
  const descend = (ids: unknown, into: Obj[] = []): Obj[] => {
    for (const id of strs(ids)) {
      const w = widgets.get(id)
      if (!w || into.includes(w)) continue
      into.push(w); descend(obj(w.data).childrenIds, into)
    }
    return into
  }
  const stageMeta = new Map<string, { title: string | null; order: number; description: Rich[]; widgets: Obj[] }>()
  // Documents keep leftovers from earlier versions. Only widgets linked from the root are part of the page.
  const linked = descend(data.childrenIds)
  const onPage = linked.length ? linked : [...widgets.values()]
  for (const w of onPage) {
    if (!/ContentVariants/.test(typeOf(w))) continue
    for (const v of objs(obj(w.data).childrenVariants)) {
      const own = descend(v.childrenIds)
      own.forEach((x) => inStage.add(String(x.id)))
      stageMeta.set(String(v.id), { title: str(v.title), order: stageMeta.size, description: rich(v.description), widgets: own })
    }
  }

  const stages = variants.map((v, i): Stage => {
    const id = str(v.id) ?? String(i), meta = stageMeta.get(id)
    const title = meta?.title ?? `Stage ${i + 1}`
    const own = meta?.widgets ?? []
    const notes = (re: RegExp) => own.filter((w) => re.test(typeOf(w))).flatMap((w) => widgetTexts(obj(w.data)))
    const pt = obj(v.passiveTree), sg = obj(v.skillGems), eq = obj(v.equipment), req = obj(sg.gemRequirements)
    const part = <T>(what: string, fallback: T, fn: () => T) => attempt(`${title}, ${what}`, fallback, fn)
    return {
      id, title, description: meta?.description ?? [],
      ...part('skill gems', { gems: [], priorityGems: [] }, () => gems(sg)),
      attributes: isObj(sg.gemRequirements) ? { str: num(req.str) ?? 0, dex: num(req.dex) ?? 0, int: num(req.int) ?? 0 } : null,
      gemNotes: notes(/SkillGems/),
      gear: part('equipment', [], () => gear(eq)),
      gearPriority: objs(eq.priorityList).filter((p) => p.isExcluded !== true).flatMap((p) => {
        const n = str(p.name) ?? (str(p.slug) ? titleize(String(p.slug)) : null)
        return n ? [{ name: n, slot: slotLabel(str(p.type) ?? ''), icon: safeUrl(p.iconURL), note: str(p.notes) }] : []
      }),
      gearNotes: notes(/WidgetEquipment/),
      tree: {
        main: nodeIds(pt.mainTree), set1: nodeIds(pt.set1Tree), set2: nodeIds(pt.set2Tree), set3: nodeIds(pt.set3Tree),
        ascendancy: nodeIds(pt.ascendancyTree),
        attributeChoice: Object.fromEntries(objs(pt.attributeNodes).flatMap((a) => {
          const s = str(a.nodeSlug), c = str(a.attribute)
          return s && c ? [[nodeId(s), c]] : []
        })),
        priority: priorityNodes(pt.mainTree), ascendancyPriority: priorityNodes(pt.ascendancyTree),
      },
      treeNotes: notes(/PassiveTree/),
      jewels: part('jewels', [], () => jewels(pt.jewels)),
      atlas: part('atlas', [], () => atlas(v.atlasTree)),
      atlasNotes: notes(/AtlasTree/),
      extra: own.filter((w) => !/SkillGems|WidgetEquipment|PassiveTree|AtlasTree/.test(typeOf(w)) && !IGNORED.test(typeOf(w)))
        .flatMap((w): TextSection[] => {
          const body = widgetTexts(obj(w.data))
          return body.length ? [{ kind: 'other', title: str(obj(w.data).title) ?? 'Notes', body }] : []
        }),
    }
  })
  stages.sort((a, b) => (stageMeta.get(a.id)?.order ?? 999) - (stageMeta.get(b.id)?.order ?? 999))

  const sections: TextSection[] = []
  let questNotes: Rich[] = []
  const videos: string[] = []
  for (const w of onPage) {
    const type = typeOf(w), d = obj(w.data)
    if (/WidgetVideo/.test(type)) { const u = safeUrl(d.videoUrl); if (u) videos.push(u) }
    if (inStage.has(String(w.id)) || IGNORED.test(type)) continue
    if (/QuestRewards/.test(type)) { questNotes = widgetTexts(d); continue }
    if (/StrengthsAndWeaknesses/.test(type)) {
      for (const kind of ['strengths', 'weaknesses'] as const) {
        const body = rich(d[kind])
        if (body.length) sections.push({ kind, title: titleize(kind), body })
      }
      continue
    }
    const title = str(d.title) ?? 'Notes', body = widgetTexts(d)
    if (body.length) sections.push({ kind: /RichText/.test(type) ? sectionKind(title) : 'other', title, body })
  }

  const tags = objs(obj(doc.tags).data)
  const tag = (group: string) => tags.find((t) => t.groupSlug === group)
  const author = obj(doc.author)
  return {
    docId, url: capture.url, name,
    author: {
      name: str(author.name) ?? 'Unknown author',
      links: objs(author.links).flatMap((l) => {
        const url = safeUrl(l.url)
        return url ? [{ label: titleize(str(obj(l.network).id) ?? 'link'), url }] : []
      }),
    },
    className: str(tag('class')?.name), ascendancy: str(tag('ascendancy')?.name), classIcon: safeUrl(tag('ascendancy')?.imageUrl) ?? safeUrl(tag('class')?.imageUrl),
    tags: tags.filter((t) => t.groupSlug !== 'class' && t.groupSlug !== 'ascendancy').flatMap((t) => str(t.name) ?? []),
    revision: num(doc.version), publishedAt: str(doc.firstPublishedAt) ?? str(doc.createdAt), updatedAt: str(doc.updatedAt),
    stages: orderStages(stages), sections,
    quests: attempt('Quest rewards', [], () => objs(obj(data.questRewards).quests).flatMap((q) => {
      const quest = obj(q.quest), reward = obj(q.reward), slug = str(quest.slug)
      if (!slug) return []
      const mods = strs(reward.modifiers)
      return [{
        slug, name: str(quest.name) ?? titleize(slug), act: str(quest.act) ?? 'Other', area: str(quest.area) ?? '',
        rewards: mods.length ? mods : strs([reward.bakedDescription]),
      }]
    })),
    questNotes, videos, pobCode: str(data.pobCode), lootFilter: str(data.lootFilter) ?? str(obj(data.lootFilter).url), warnings,
  }
}
