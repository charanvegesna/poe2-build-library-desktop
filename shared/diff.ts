import type { Build, Change, ChangeGroup, Rich, Stage } from './types.ts'
import { richText } from './normalize.ts'

export type NodeName = (id: string) => string

/** Items added, removed, and whether the ones that stayed changed order. */
function listDiff<T>(before: T[], after: T[], key: (x: T) => string, label: (x: T) => string, nodes = false): Change[] {
  const b = new Map(before.map((x) => [key(x), x])), a = new Map(after.map((x) => [key(x), x]))
  const id = (k: string) => (nodes ? { nodeId: k } : {})
  const out: Change[] = []
  for (const [k, x] of a) if (!b.has(k)) out.push({ kind: 'added', label: label(x), ...id(k) })
  for (const [k, x] of b) if (!a.has(k)) out.push({ kind: 'removed', label: label(x), ...id(k) })
  const keptB = [...b.keys()].filter((k) => a.has(k)), keptA = [...a.keys()].filter((k) => b.has(k))
  if (keptB.some((k, i) => k !== keptA[i])) {
    const show = (ks: string[], m: Map<string, T>) => ks.slice(0, 8).map((k) => label(m.get(k)!)).join(' > ') + (ks.length > 8 ? ' …' : '')
    out.push(nodes
      ? { kind: 'reordered', label: 'Order of the path changed' }
      : { kind: 'reordered', label: 'Order changed', detail: show(keptA, a) })
  }
  return out
}

function textDiff(before: Rich[], after: Rich[]): Change[] {
  const lines = (r: Rich[]) => richText(r).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const b = lines(before), a = lines(after)
  const bs = new Set(b), as = new Set(a)
  return [
    ...a.filter((l) => !bs.has(l)).map((label): Change => ({ kind: 'added', label })),
    ...b.filter((l) => !as.has(l)).map((label): Change => ({ kind: 'removed', label })),
  ]
}

function stageDiff(b: Stage, a: Stage, nodeName: NodeName): ChangeGroup[] {
  const g = (area: string, changes: Change[]): ChangeGroup => ({ area, stage: a.title, changes })
  const node = (area: string, x: string[], y: string[]) => g(area, listDiff(x, y, (s) => s, nodeName, true))
  const out = [
    node('Passive tree', b.tree.main, a.tree.main),
    node('Weapon set 1 passives', b.tree.set1, a.tree.set1),
    node('Weapon set 2 passives', b.tree.set2, a.tree.set2),
    node('Ascendancy', b.tree.ascendancy, a.tree.ascendancy),
  ]
  const skills = listDiff(b.gems, a.gems, (x) => x.slug, (x) => x.name)
  for (const gem of a.gems) {
    const old = b.gems.find((x) => x.slug === gem.slug)
    if (!old) continue
    for (const c of listDiff(old.supports, gem.supports, (x) => x.slug, (x) => x.name)) {
      if (c.kind !== 'reordered') skills.push({ ...c, detail: `support for ${gem.name}` })
    }
    if (old.level !== gem.level && gem.level != null) skills.push({ kind: 'changed', label: gem.name, detail: `level ${old.level ?? 'unset'} → ${gem.level}` })
    if (old.weaponSet !== gem.weaponSet) skills.push({ kind: 'changed', label: gem.name, detail: gem.weaponSet ? `now on weapon set ${gem.weaponSet}` : 'no longer tied to a weapon set' })
  }
  out.push(g('Skills', skills))
  out.push(g('Gem priority', listDiff(b.priorityGems, a.priorityGems, (x) => `${x.parent}/${x.slug}`, (x) => x.name)))
  const gear: Change[] = []
  for (const slot of new Set([...b.gear, ...a.gear].map((s) => s.slot))) {
    const x = b.gear.find((s) => s.slot === slot), y = a.gear.find((s) => s.slot === slot)
    if (!x && y) gear.push({ kind: 'added', label: y.item.name, detail: y.label })
    else if (x && !y) gear.push({ kind: 'removed', label: x.item.name, detail: x.label })
    else if (x && y) {
      if (x.item.slug !== y.item.slug) gear.push({ kind: 'changed', label: `${x.item.name} → ${y.item.name}`, detail: y.label })
      else {
        const mods = (i: typeof x.item) => [...i.mods.map((m) => m.text), ...(i.mods.length ? [] : i.affixes), ...i.runes.map((r) => r.name)]
        const d = listDiff(mods(x.item), mods(y.item), (s) => s, (s) => s).filter((c) => c.kind !== 'reordered')
        if (d.length) gear.push({ kind: 'changed', label: y.item.name, detail: d.map((c) => `${c.kind === 'added' ? '+' : '−'} ${c.label}`).join('; ') })
      }
    }
  }
  out.push(g('Equipment', gear))
  out.push(g('Jewels', listDiff(b.jewels, a.jewels, (x) => `${x.slug}@${x.node}`, (x) => x.name).filter((c) => c.kind !== 'reordered')))
  for (const s of a.atlas) out.push(g(`Atlas: ${s.label}`, listDiff(b.atlas.find((x) => x.key === s.key)?.nodes ?? [], s.nodes, (x) => x, (x) => `Atlas node ${x}`).filter((c) => c.kind !== 'reordered')))
  for (const s of b.atlas) if (!a.atlas.some((x) => x.key === s.key)) out.push(g(`Atlas: ${s.label}`, [{ kind: 'removed', label: `${s.nodes.length} nodes` }]))
  out.push(g('Stage notes', textDiff(b.description, a.description)))
  out.push(g('Gem notes', textDiff(b.gemNotes, a.gemNotes)))
  out.push(g('Equipment notes', textDiff(b.gearNotes, a.gearNotes)))
  out.push(g('Tree notes', textDiff([...b.treeNotes, ...b.atlasNotes], [...a.treeNotes, ...a.atlasNotes])))
  out.push(g('Other notes', textDiff(b.extra.flatMap((x) => x.body), a.extra.flatMap((x) => x.body))))
  return out
}

/** Compares two snapshots of the same guide. Returns only groups that contain changes. */
export function diffBuilds(before: Build, after: Build, nodeName: NodeName = (id) => `Node ${id}`): ChangeGroup[] {
  const out: ChangeGroup[] = []
  const push = (area: string, changes: Change[]) => out.push({ area, stage: null, changes })
  if (before.name !== after.name) push('Title', [{ kind: 'changed', label: `${before.name} → ${after.name}` }])
  push('Stages', [
    ...listDiff(before.stages, after.stages, (s) => s.id, (s) => s.title),
    ...after.stages.flatMap((s): Change[] => {
      const old = before.stages.find((x) => x.id === s.id)
      return old && old.title !== s.title ? [{ kind: 'changed', label: `${old.title} → ${s.title}` }] : []
    }),
  ])
  for (const s of after.stages) {
    const old = before.stages.find((x) => x.id === s.id)
    if (old) out.push(...stageDiff(old, s, nodeName))
  }
  const titles = new Set([...before.sections, ...after.sections].map((s) => s.title))
  for (const t of titles) {
    const of = (x: Build) => x.sections.filter((s) => s.title === t).flatMap((s) => s.body)
    push(t, textDiff(of(before), of(after)))
  }
  push('Quest rewards', listDiff(before.quests, after.quests, (q) => q.slug, (q) => `${q.act}: ${q.name}`).filter((c) => c.kind !== 'reordered'))
  push('Class and tags', listDiff(
    [before.className, before.ascendancy, ...before.tags].filter((x) => x != null), [after.className, after.ascendancy, ...after.tags].filter((x) => x != null),
    (x) => x, (x) => x).filter((c) => c.kind !== 'reordered'))
  push('Resources', [
    ...listDiff(before.videos, after.videos, (v) => v, (v) => v).filter((c) => c.kind !== 'reordered'),
    ...(before.pobCode !== after.pobCode ? [{ kind: 'changed', label: 'Path of Building code' } as Change] : []),
    ...(before.lootFilter !== after.lootFilter ? [{ kind: 'changed', label: 'Loot filter' } as Change] : []),
  ])
  return out.filter((g) => g.changes.length)
}
