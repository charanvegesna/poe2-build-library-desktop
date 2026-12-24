/** Works out whether a guide is behind the game. */
export interface GameVersion { version: string; date: string }
/** Used until the wiki's list of versions has been read. */
export const KNOWN_VERSIONS: GameVersion[] = [
  { version: '1.0.1', date: '2026-12-23' }, { version: '1.0.0', date: '2026-12-11' }, { version: '0.5.0', date: '2026-05-29' }, { version: '0.4.0', date: '2025-12-12' },
  { version: '0.3.0', date: '2025-08-29' }, { version: '0.2.0', date: '2025-04-04' }, { version: '0.1.0', date: '2024-12-06' },
]
export interface Freshness {
  /** `old`: made for an earlier big patch. `maybe`: says so, but was edited later. `behind`: right big patch, but a smaller one came out since. */
  level: 'current' | 'behind' | 'maybe' | 'old'
  label: string; text: string
}
interface Guide { name: string; patch: string | null; updatedAt: string | null }

const big = (version: string) => /^(\d+)\.(\d+)/.exec(version)?.slice(1, 3).map(Number) as [number, number] | undefined
const compare = (a: [number, number], b: [number, number]) => a[0] - b[0] || a[1] - b[1]
const nice = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

/** The patch a guide says it is for: Mobalytics' own tag ("1.0 CoW"), else a title such as "[1.0] Cyclone". */
export function guidePatch(g: Guide, versions: GameVersion[]): [number, number] | null {
  const tag = g.patch && big(g.patch.trim())
  if (tag) return tag
  // Titles hold other numbers too, such as "2.5 div", so only real versions count.
  const real = new Set(versions.map((v) => big(v.version)!.join('.')))
  const named = [...g.name.matchAll(/(?<![\d.])(\d+\.\d+)(?:\.\d+)?[a-z]?(?![\d.])/g)].map((m) => m[1]).find((v) => real.has(v))
  return named ? big(named)! : null
}
export function freshness(g: Guide, versions: GameVersion[], now = new Date()): Freshness | null {
  const today = now.toISOString().slice(0, 10)
  const out = versions.filter((v) => v.date <= today).sort((a, b) => b.date.localeCompare(a.date))
  const latest = out[0], updated = g.updatedAt?.slice(0, 10) ?? null
  if (!latest) return null
  const game = big(latest.version)!, name = game.join('.')
  const release = out.findLast((v) => compare(big(v.version)!, game) === 0)!
  const mine = guidePatch(g, versions), before = mine ? compare(mine, game) : updated ? (updated < release.date ? -1 : 0) : null
  if (before === null) return null
  if (before < 0) {
    if (!mine) return { level: 'old', label: 'Outdated', text: `Last updated on ${nice(updated!)}, before patch ${name} came out on ${nice(release.date)}.` }
    if (updated && updated >= release.date) return { level: 'maybe', label: 'Maybe outdated', text: `Marked for patch ${mine.join('.')}, but edited on ${nice(updated)}, after patch ${name} came out. The author may just not have changed the mark.` }
    return { level: 'old', label: 'Outdated', text: `Made for patch ${mine.join('.')}. The game has been on ${name} since ${nice(release.date)}.` }
  }
  if (updated && updated < latest.date) return { level: 'behind', label: `Before ${latest.version}`, text: `Made for the current big patch, but not updated since ${latest.version} came out on ${nice(latest.date)}.` }
  return { level: 'current', label: 'Current', text: `Up to date for patch ${latest.version}.` }
}
