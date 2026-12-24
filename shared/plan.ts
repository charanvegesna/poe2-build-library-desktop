import type { Tree } from './tree.ts'
import type { Build, Stage } from './types.ts'

/** Level range from a stage title such as "Level 16-50 (Act 2, 3, 4)" or "Level 75". Null if the title has none. */
export function stageLevels(title: string): [number, number] | null {
  const m = /\b(?:levels?|lvl?s?)\.?\s*(\d{1,3})(?:\s*(?:-|–|—|to)\s*(\d{1,3}))?(\s*\+)?/i.exec(title)
  if (!m) return null
  const from = Number(m[1]), to = m[2] ? Number(m[2]) : m[3] ? 100 : from
  return from <= to ? [from, to] : null
}
const actOf = (title: string): number | null => {
  const m = /\bact\s*(\d+)/i.exec(title)
  return m ? Number(m[1]) : null
}
/**
 * Puts leveling stages first, in level order (or act order when a guide names no levels).
 * Stages without a number stay behind the one they follow, so "End of Act 1" keeps its place.
 * Whatever the author listed ahead of the leveling stages, usually endgame setups, goes last.
 */
export function orderStages<T extends { title: string }>(stages: T[]): T[] {
  const byLevel = stages.some((s) => stageLevels(s.title))
  const rank = (s: T) => (byLevel ? stageLevels(s.title)?.[0] ?? null : actOf(s.title))
  const first = stages.findIndex((s) => rank(s) !== null)
  if (first < 0) return stages
  const last = stages.findLastIndex((s) => rank(s) !== null)
  const lead = stages.slice(0, first)
  const belongsFirst = (s: T) => actOf(s.title) !== null || /levell?ing|campaign|beginner|intro/i.test(s.title)
  const groups: { rank: number; stages: T[] }[] = []
  for (const s of stages.slice(first, last + 1)) {
    const r = rank(s)
    if (r === null) groups.at(-1)!.stages.push(s)
    else groups.push({ rank: r, stages: [s] })
  }
  groups.sort((a, b) => a.rank - b.rank)
  return [...lead.filter(belongsFirst), ...groups.flatMap((g) => g.stages), ...stages.slice(last + 1), ...lead.filter((s) => !belongsFirst(s))]
}
/** First monster level of acts 1 to 6 and of the endgame, from the wiki's list of areas. */
export const ACT_STARTS = [1, 16, 33, 46, 54, 61, 65]
/** The level a stage is meant to start at. Besides "Level 16-50" it reads "23+ Unarmed", "Act 3-6" and "Early Endgame". */
export function stageStart(title: string): number | null {
  const plus = /^\s*(\d{1,2})\s*\+(?!\s*(?:div|ex|mirror))/i.exec(title), act = actOf(title)
  return stageLevels(title)?.[0] ?? (plus ? Number(plus[1]) : null) ?? (act ? ACT_STARTS[act - 1] : null) ?? (/\bend\s?-?game\b|\bmaps?\b|\bmapping\b/i.test(title) ? 65 : null)
}
export function stageForLevel(build: Build, level: number): Stage | null {
  let best: Stage | null = null, start = -1
  for (const s of build.stages) {
    const from = stageStart(s.title)
    if (from !== null && level >= from && from > start) { best = s; start = from }
  }
  return best
}

export interface Need { key: string; name: string; detail: string; icon: string | null; tradeUrl?: string | null; kind: 'gem' | 'gear' }
/** Keys are stable across snapshots, so ticks survive guide updates. */
export const keys = {
  passive: (id: string) => `passive:${id}`,
  gem: (slug: string) => `gem:${slug}`,
  support: (gem: string, slug: string) => `support:${gem}/${slug}`,
  gear: (slot: string, slug: string) => `gear:${slot}/${slug}`,
  jewel: (slug: string, node: string | null) => `jewel:${slug}@${node ?? ''}`,
  quest: (slug: string) => `quest:${slug}`,
}
export function stageNeeds(s: Stage): Need[] {
  return [
    ...s.gems.flatMap((g): Need[] => [
      { key: keys.gem(g.slug), name: g.name, detail: 'Skill gem', icon: g.icon, kind: 'gem' },
      ...g.supports.map((x): Need => ({ key: keys.support(g.slug, x.slug), name: x.name, detail: `Support for ${g.name}`, icon: x.icon, kind: 'gem' })),
    ]),
    ...s.gear.map((x): Need => ({ key: keys.gear(x.slot, x.item.slug), name: x.item.name, detail: x.label, icon: x.item.icon, tradeUrl: x.item.tradeUrl, kind: 'gear' })),
    ...s.jewels.map((j): Need => ({ key: keys.jewel(j.slug, j.node), name: j.name, detail: 'Jewel', icon: j.icon, tradeUrl: j.tradeUrl, kind: 'gear' })),
  ].filter((n, i, all) => all.findIndex((m) => m.key === n.key) === i)
}

/** Class and ascendancy start nodes are free, so they should not count as passives to take. */
export function withoutStarts(build: Build, tree: Tree): Build {
  const free = new Set(tree.nodes.filter((n) => n.kind === 'start' || n.kind === 'ascStart').map((n) => n.id))
  const keep = (ids: string[]) => ids.filter((id) => !free.has(id))
  return {
    ...build,
    stages: build.stages.map((s) => ({ ...s, tree: { ...s.tree, main: keep(s.tree.main), set1: keep(s.tree.set1), set2: keep(s.tree.set2), ascendancy: keep(s.tree.ascendancy) } })),
  }
}
