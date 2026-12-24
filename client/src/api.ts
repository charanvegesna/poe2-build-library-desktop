import type { Build, BuildSummary, ChangeGroup, Progress, SnapshotInfo } from '../../shared/types.ts'
import type { GameVersion } from '../../shared/patch.ts'
import type { ItemData } from '../../shared/items.ts'
import type { Tree } from '../../shared/tree.ts'

export interface BuildDetail { summary: BuildSummary; build: Build; snapshots: SnapshotInfo[]; progress: Progress; notes: string }
export interface WikiHit { title: string; itemClass: string | null; rarity: string | null; level: string | null; icon: string | null }
/** What the wiki knows about an item, for whatever a guide leaves out. */
export interface ItemFacts { itemClass: string | null; base: string | null; requires: string[]; implicit: string[]; explicit: string[] }
export interface WikiPage { title: string; html: string; url: string }

async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method, signal, headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new Error('The app is not responding. Close it and open it again.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status}).`)
  return data as T
}
const q = encodeURIComponent
export const api = {
  builds: () => call<BuildSummary[]>('GET', '/builds'),
  build: (id: number) => call<BuildDetail>('GET', `/builds/${id}`),
  remove: (id: number) => call('DELETE', `/builds/${id}`),
  seen: (id: number) => call('POST', `/builds/${id}/seen`),
  diff: (id: number, from: number, to: number) => call<ChangeGroup[]>('GET', `/builds/${id}/diff?from=${from}&to=${to}`),
  saveProgress: (id: number, p: Progress) => call('PUT', `/builds/${id}/progress`, p),
  saveNotes: (id: number, body: string) => call('PUT', `/builds/${id}/notes`, { body }),
  tree: () => call<Tree>('GET', '/tree'),
  gameVersions: () => call<GameVersion[]>('GET', '/game'),
  items: () => call<ItemData>('GET', '/items'),
  wikiSearch: (text: string, signal?: AbortSignal) => call<WikiHit[]>('GET', `/wiki/search?q=${q(text)}`, undefined, signal),
  wikiIcons: (names: string, signal?: AbortSignal) => call<Record<string, string>>('GET', `/wiki/icons?names=${encodeURIComponent(names)}`, undefined, signal),
  wikiItems: (names: string, signal?: AbortSignal) => call<Record<string, ItemFacts>>('GET', `/wiki/items?names=${q(names)}`, undefined, signal),
  wikiPage: (title: string, signal?: AbortSignal) => call<WikiPage>('GET', `/wiki/page?title=${q(title)}`, undefined, signal),
}

const DATE = new Intl.DateTimeFormat('en', { dateStyle: 'medium' })
const DATE_TIME = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })
export const day = (iso: string | null) => (iso ? DATE.format(new Date(iso)) : 'unknown')
export const moment = (iso: string) => DATE_TIME.format(new Date(iso))
