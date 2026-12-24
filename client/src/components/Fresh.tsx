import { useEffect, useMemo, useState } from 'react'
import { freshness, KNOWN_VERSIONS, type GameVersion } from '../../../shared/patch.ts'
import type { BuildSummary } from '../../../shared/types.ts'
import { api, day } from '../api.ts'

let known: GameVersion[] = KNOWN_VERSIONS
let asked: Promise<GameVersion[]> | null = null
function useFreshness(b: BuildSummary) {
  const [versions, set] = useState(known)
  useEffect(() => {
    let on = true
    asked ??= api.gameVersions().then((v) => (known = v))
    asked.then((v) => { if (on) set(v) }, () => { asked = null })
    return () => { on = false }
  }, [])
  return useMemo(() => freshness(b, versions), [b, versions])
}
/** A small mark for lists of builds. Shows nothing for a guide that is up to date. */
export function FreshBadge({ build }: { build: BuildSummary }) {
  const f = useFreshness(build)
  return f && f.level !== 'current' ? <span className={`badge fresh-${f.level}`} title={f.text}>{f.label}</span> : null
}
export function FreshNote({ build }: { build: BuildSummary }) {
  const f = useFreshness(build)
  if (!f || f.level === 'current') return null
  const days = Math.floor((Date.now() - Date.parse(build.lastCheckedAt)) / 86_400_000)
  return (
    <p className={`note fresh fresh-${f.level}`} role="note"><strong>{f.level === 'behind' ? 'A newer patch is out' : f.label}.</strong> {f.text}{' '}
      {f.level !== 'behind' && 'Skills, passives and items may have changed since. '}
      {days >= 1 ? `You last checked on ${day(build.lastCheckedAt)}, so press Check for update to see if the author has caught up.` : 'You checked for an update today.'}</p>
  )
}
export function FreshText({ build }: { build: BuildSummary }) {
  const f = useFreshness(build)
  return f?.level === 'current' ? <> {f.text}</> : null
}
