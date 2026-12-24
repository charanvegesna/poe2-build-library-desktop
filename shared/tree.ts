/** Converts Path of Building's tree.json into a compact form the canvas can draw. */
export type NodeKind = 'normal' | 'notable' | 'keystone' | 'jewel' | 'attribute' | 'start' | 'ascStart' | 'mastery'
/** `icon` and `frame` (allocated, not allocated) are names in tree-art.json. Most nodes use the usual frame of their kind. */
export interface TreeNode { id: string; name: string; stats: string[]; x: number; y: number; kind: NodeKind; asc: string | null; icon: string; frame?: [string, string] }
/** Straight edge, or an arc around (cx, cy) running clockwise from angle a0 to a1. */
export interface TreeEdge { a: string; b: string; arc?: { cx: number; cy: number; r: number; a0: number; a1: number } }
export interface Tree {
  version: string
  nodes: TreeNode[]
  edges: TreeEdge[]
  classes: { name: string; start: string | null; ascendancies: string[] }[]
  /** Ids of selectable options (such as an attribute choice) mapped to the node that offers them. */
  options: Record<string, { node: string; name: string; stats: string[]; icon: string }>
}

interface RawNode {
  name: string; stats?: string[]; group: number; orbit: number; orbitIndex: number
  connections: { id: number; orbit: number }[]; ascendancyName?: string
  isNotable?: boolean; isKeystone?: boolean; isJewelSocket?: boolean; isAttribute?: boolean
  isAscendancyStart?: boolean; isOnlyImage?: boolean; classesStart?: string[]
  icon?: string; nodeOverlay?: { alloc: string; unalloc: string }
  options?: { id?: number; effectId?: number; name: string; stats?: string[]; icon?: string }[]
}
export interface RawTree {
  tree: string
  nodes: Record<string, RawNode>
  groups: ({ x: number; y: number } | null)[]
  constants: { orbitRadii: number[]; orbitAnglesByOrbit: number[][] }
  classes: { name: string; ascendancies?: { name: string }[] }[]
}

/** "[Poison|Poisoned] enemies" -> "Poisoned enemies" */
export const cleanStat = (s: string): string => s.replace(/\[(?:[^\]|]*\|)?([^\]|]*)\]/g, '$1')

/** Must match the names written by scripts/update-tree-art.py. */
const artName = (path = '') => path.replace(/^Art\/2DArt\/SkillIcons\//, '').replace(/^art\/textures\/interface\/2d\/2dart\/uiimages\/ingame\//, '').replace(/\.dds$/, '')

function kindOf(n: RawNode): NodeKind {
  if (n.classesStart) return 'start'
  if (n.isAscendancyStart) return 'ascStart'
  if (n.isOnlyImage) return 'mastery'
  if (n.isKeystone) return 'keystone'
  if (n.isJewelSocket) return 'jewel'
  if (n.isNotable) return 'notable'
  if (n.isAttribute) return 'attribute'
  return 'normal'
}

export function buildTree(raw: RawTree): Tree {
  const { orbitRadii, orbitAnglesByOrbit } = raw.constants
  const nodes: TreeNode[] = []
  const at = new Map<string, TreeNode>()
  const options: Tree['options'] = {}
  for (const [id, n] of Object.entries(raw.nodes)) {
    const group = raw.groups[n.group - 1] // Lua data: groups count from 1
    const angle = orbitAnglesByOrbit[n.orbit]?.[n.orbitIndex], radius = orbitRadii[n.orbit]
    if (!group || angle === undefined || radius === undefined) continue
    const node: TreeNode = {
      id, name: n.name, stats: (n.stats ?? []).flatMap((s) => cleanStat(s).split('\n')),
      x: Math.round((group.x + Math.sin(angle) * radius) * 10) / 10,
      y: Math.round((group.y - Math.cos(angle) * radius) * 10) / 10,
      kind: kindOf(n), asc: n.ascendancyName ?? null, icon: artName(n.icon),
      ...(n.nodeOverlay ? { frame: [artName(n.nodeOverlay.alloc), artName(n.nodeOverlay.unalloc)] as [string, string] } : {}),
    }
    nodes.push(node); at.set(id, node)
    for (const o of Array.isArray(n.options) ? n.options : []) {
      options[String(o.id ?? o.effectId)] = { node: id, name: o.name, stats: (o.stats ?? []).map(cleanStat), icon: artName(o.icon) }
    }
  }

  const edges: TreeEdge[] = []
  const seen = new Set<string>()
  for (const [id, n] of Object.entries(raw.nodes)) {
    const p = at.get(id)
    if (!p || p.kind === 'mastery') continue
    for (const c of n.connections) {
      const q = at.get(String(c.id)), m = raw.nodes[String(c.id)]
      if (!q || !m || q.kind === 'mastery' || p.asc !== q.asc) continue
      const key = [id, q.id].sort().join('-')
      if (seen.has(key)) continue
      seen.add(key)
      const edge: TreeEdge = { a: id, b: q.id }
      let cx: number | null = null, cy = 0, r = 0
      if (c.orbit !== 0 && orbitRadii[Math.abs(c.orbit)]) {
        r = orbitRadii[Math.abs(c.orbit)]
        const dx = q.x - p.x, dy = q.y - p.y, dist = Math.hypot(dx, dy)
        if (dist > 0 && dist < r * 2) {
          const perp = Math.sqrt(r * r - (dist * dist) / 4) * (c.orbit > 0 ? 1 : -1)
          cx = p.x + dx / 2 + perp * (dy / dist)
          cy = p.y + dy / 2 - perp * (dx / dist)
        }
      } else if (c.orbit === 0 && n.group === m.group && n.orbit === m.orbit && n.orbit > 0) {
        const g = raw.groups[n.group - 1]!
        cx = g.x; cy = g.y; r = orbitRadii[n.orbit]
      }
      if (cx !== null) {
        let a0 = Math.atan2(p.y - cy, p.x - cx), a1 = Math.atan2(q.y - cy, q.x - cx)
        const sweep = (a1 - a0 + Math.PI * 2) % (Math.PI * 2)
        if (sweep > Math.PI) [a0, a1] = [a1, a0] // always draw the short way round
        edge.arc = { cx, cy, r, a0, a1 }
      }
      edges.push(edge)
    }
  }
  const starts = Object.entries(raw.nodes).filter(([, n]) => n.classesStart)
  return {
    version: raw.tree, nodes, edges, options,
    classes: raw.classes.map((c) => ({
      name: c.name, start: starts.find(([, n]) => n.classesStart!.includes(c.name))?.[0] ?? null,
      ascendancies: (c.ascendancies ?? []).map((a) => a.name),
    })),
  }
}
