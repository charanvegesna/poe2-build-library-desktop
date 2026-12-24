import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import type { Build, BuildSummary, Progress } from '../../shared/types.ts'
import { withoutStarts } from '../../shared/plan.ts'
import type { Tree } from '../../shared/tree.ts'
import { api, day, moment, type BuildDetail } from './api.ts'
import { BuildContext, WikiContext, type Ctx } from './ctx.tsx'
import { useImporter } from './importer.ts'
import { BuildMenu } from './components/BuildMenu.tsx'
import { FreshBadge, FreshNote, FreshText } from './components/Fresh.tsx'
import { ImportBar, ImportStatus } from './components/ImportBar.tsx'
import { Icon } from './components/bits.tsx'
import { WikiPanel, WikiSearch } from './components/Wiki.tsx'
import { GemPriority, HowItPlays, More, Overview, Resources, SkillTree } from './components/sections/guide.tsx'
import { LevelOrder, Quests, SkillOrder } from './components/sections/leveling.tsx'
import { Atlas, Equipment, Jewels } from './components/sections/gear.tsx'
import { Resistances, StatsToLookFor, Upgrades } from './components/sections/mygear.tsx'
import { Compare, MyProgress, Notes, Shopping } from './components/sections/mine.tsx'
import { Changes } from './components/sections/changes.tsx'

interface Section { id: string; title: string; group: string; view: ComponentType; staged?: boolean; when?: (b: Build) => boolean }
const has = (...kinds: string[]) => (b: Build) => b.sections.some((s) => kinds.includes(s.kind))
const SECTIONS: Section[] = [
  { id: 'overview', title: 'Overview', group: 'Guide', view: Overview, staged: true },
  { id: 'plays', title: 'How it plays', group: 'Guide', view: HowItPlays, when: has('plays') },
  { id: 'tree', title: 'Skill tree', group: 'Guide', view: SkillTree, staged: true },
  { id: 'gems', title: 'Gem priority', group: 'Guide', view: GemPriority, staged: true, when: (b) => b.stages.some((s) => s.priorityGems.length || s.gemNotes.length) },
  { id: 'resources', title: 'Resources', group: 'Guide', view: Resources },
  { id: 'more', title: 'More from this guide', group: 'Guide', view: More, staged: true, when: (b) => has('other')(b) || b.stages.some((s) => s.extra.length) },
  { id: 'levels', title: 'Level order', group: 'Leveling', view: LevelOrder, staged: true },
  { id: 'skills', title: 'Skill order', group: 'Leveling', view: SkillOrder, staged: true },
  { id: 'quests', title: 'Quest rewards', group: 'Leveling', view: Quests, when: (b) => !!b.quests.length },
  { id: 'gear', title: 'Equipment', group: 'Gear', view: Equipment, staged: true, when: (b) => b.stages.some((s) => s.gear.length || s.gearNotes.length) },
  { id: 'jewels', title: 'Jewels & ascendancy', group: 'Gear', view: Jewels, staged: true, when: (b) => b.stages.some((s) => s.jewels.length || s.tree.ascendancy.length) },
  { id: 'atlas', title: 'Atlas & endgame', group: 'Gear', view: Atlas, staged: true, when: (b) => b.stages.some((s) => s.atlas.length || s.atlasNotes.length) },
  { id: 'upgrades', title: 'Upgrades', group: 'My gear', view: Upgrades, staged: true },
  { id: 'resists', title: 'Resistances', group: 'My gear', view: Resistances, staged: true },
  { id: 'stats', title: 'Stats to look for', group: 'My gear', view: StatsToLookFor, staged: true },
  { id: 'progress', title: 'My progress', group: 'Mine', view: MyProgress },
  { id: 'shopping', title: 'Shopping list', group: 'Mine', view: Shopping },
  { id: 'notes', title: 'My notes', group: 'Mine', view: Notes },
  { id: 'compare', title: 'Compare', group: 'Mine', view: Compare },
  { id: 'changes', title: 'Changes', group: 'History', view: Changes },
]

function useRoute() {
  const read = () => { const m = /^#\/build\/(\d+)(?:\/([a-z]+))?/.exec(location.hash); return { id: m ? Number(m[1]) : null, section: m?.[2] ?? 'overview' } }
  const [route, set] = useState(read)
  useEffect(() => { const on = () => set(read()); window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on) }, [])
  return route
}
const go = (id: number | null, section = 'overview') => { location.hash = id === null ? '#/' : `#/build/${id}/${section}` }

export function App() {
  const route = useRoute()
  const [builds, setBuilds] = useState<BuildSummary[] | null>(null)
  const [detail, setDetail] = useState<BuildDetail | null>(null)
  const [tree, setTree] = useState<Tree | null>(null)
  const [error, setError] = useState('')
  const [menu, setMenu] = useState(false)
  const [wiki, setWiki] = useState<string | null>(null)
  const [stageId, setStageId] = useState<string | null>(null)
  const current = useRef(route.id); current.current = route.id

  const loadList = useCallback(() => api.builds().then((b) => { setBuilds(b); setError('') }, (e: Error) => setError(e.message)), [])
  const load = useCallback(async (id: number) => {
    try { const d = await api.build(id); if (current.current === id) { setDetail(d); setError('') } } catch (e) { if (current.current === id) { setDetail(null); setError((e as Error).message) } }
  }, [])
  const refresh = useCallback(() => { void loadList(); if (current.current !== null) void load(current.current) }, [load, loadList])
  const importer = useImporter(useCallback((r) => {
    if (r.status === 'created') { setMenu(false); go(r.id) }
    refresh()
  }, [refresh]))

  useEffect(() => { void loadList(); api.tree().then(setTree, (e: Error) => setError(e.message)) }, [loadList])
  useEffect(() => { setDetail(null); setStageId(null); if (route.id !== null) void load(route.id) }, [route.id, load])
  // Guides can also be saved or refreshed from the Browse guides window.
  useEffect(() => window.desktop.onLibraryChange((id) => { if (id !== null) go(id); refresh() }), [refresh])
  useEffect(() => { document.title = detail ? `${detail.build.name} – PoE2 Build Library` : 'PoE2 Build Library' }, [detail])
  const openWiki = useCallback((t: string) => setWiki(t), [])
  const closeWiki = useCallback(() => setWiki(null), [])

  return (
    <WikiContext value={openWiki}>
      <header className="top">
        <button className="burger" onClick={() => { importer.reset(); setMenu(true) }} aria-label="Saved builds" aria-haspopup="dialog"><span /><span /><span />{builds?.some((b) => b.hasUnseenChanges) && <i />}</button>
        <a className="brand" href="#/">PoE2 Build Library</a>
        <button className="browse" onClick={() => window.desktop.browse()}>Browse guides</button>
        <WikiSearch onOpen={openWiki} />
      </header>
      <BuildMenu open={menu} onClose={() => setMenu(false)} builds={builds ?? []} current={route.id} onOpen={(id) => go(id)} importer={importer}
        onRemoved={(id) => { if (id === route.id) go(null); void loadList() }} />
      <div className={wiki ? 'body with-wiki' : 'body'}>
        <main>
          {error && <p className="status bad" role="alert">{error}</p>}
          {route.id === null ? <Home builds={builds} importer={importer} /> : detail && detail.summary.id === route.id
            ? <BuildView key={route.id} detail={detail} builds={builds ?? []} tree={tree} section={route.section} stageId={stageId} setStageId={setStageId} openWiki={openWiki} refresh={refresh} importer={importer} />
            : !error && <p className="status"><span className="spin" />Loading build…</p>}
        </main>
        {wiki && <WikiPanel title={wiki} onOpen={openWiki} onClose={closeWiki} />}
      </div>
    </WikiContext>
  )
}

function Home({ builds, importer }: { builds: BuildSummary[] | null; importer: ReturnType<typeof useImporter> }) {
  return (
    <div className="home">
      <h1>{builds?.length ? 'Import another build' : 'Import your first build'}</h1>
      <p>Paste a Mobalytics PoE2 guide. It is loaded in the background and split into tree, gems, leveling and gear.</p>
      <ImportBar importer={importer} />
      {!!builds?.length && <><h2>Saved builds</h2><ul className="shelf">{builds.map((b) => (
        <li key={b.id}><a href={`#/build/${b.id}`}><Icon src={b.classIcon} size={48} /><span><strong>{b.name}</strong><small>{b.ascendancy ?? b.className} by {b.author}</small><small>Updated {day(b.updatedAt)}</small></span><FreshBadge build={b} />{b.hasUnseenChanges && <span className="badge">Changed</span>}</a></li>
      ))}</ul></>}
    </div>
  )
}

interface ViewProps {
  detail: BuildDetail; builds: BuildSummary[]; tree: Tree | null; section: string; stageId: string | null
  setStageId: (id: string) => void; openWiki: (t: string) => void; refresh: () => void; importer: ReturnType<typeof useImporter>
}
function BuildView({ detail: loaded, builds, tree, section, stageId, setStageId, openWiki, refresh, importer }: ViewProps) {
  const detail = useMemo(() => (tree ? { ...loaded, build: withoutStarts(loaded.build, tree) } : loaded), [loaded, tree])
  const { build, summary } = detail
  const [progress, setProgress] = useState<Progress>(detail.progress)
  const [saveError, setSaveError] = useState('')
  const update = useCallback((p: Partial<Progress>) => {
    setProgress((old) => {
      const next = { ...old, ...p }
      return { ...next, done: [...new Set(next.done)] }
    })
  }, [])
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    api.saveProgress(summary.id, progress).then(() => setSaveError(''), (e: Error) => setSaveError(`Your progress was not saved. ${e.message}`))
  }, [progress, summary.id])

  const sections = SECTIONS.filter((s) => !s.when || s.when(build))
  const active = sections.find((s) => s.id === section) ?? sections[0]
  const index = Math.max(0, build.stages.findIndex((s) => s.id === (stageId ?? progress.stageId)))
  const stage = build.stages[index]
  const ctx: Ctx = useMemo(() => ({
    detail, builds, stage, previous: build.stages[index - 1] ?? null, setStage: setStageId, tree, progress, update,
    toggle: (key) => update({ done: progress.done.includes(key) ? progress.done.filter((k) => k !== key) : [...progress.done, key] }),
    openWiki, go: (s) => go(summary.id, s), refresh,
  }), [detail, builds, stage, build, index, setStageId, tree, progress, update, openWiki, summary.id, refresh])
  const View = active.view
  const mine = importer.state.phase !== 'idle' && importer.state.url === build.url
  return (
    <BuildContext value={ctx}>
      <div className="build-head">
        <Icon src={build.classIcon} size={64} />
        <div>
          <h1>{build.name}</h1>
          <p>{[build.ascendancy, build.className].filter(Boolean).join(' ')} by {build.author.name}{build.tags.length ? <span className="tags">{build.tags.map((t) => <span key={t}>{t}</span>)}</span> : null}</p>
          <p className="dim">Updated on {day(build.updatedAt)}.<FreshText build={summary} /> Last checked {moment(summary.lastCheckedAt)}. <a href={build.url} target="_blank" rel="noreferrer noopener">Original guide</a></p>
        </div>
        <div className="actions">
          <button className="primary" onClick={() => importer.start(build.url)} disabled={importer.state.phase === 'working'}>Check for update</button>
          {summary.hasUnseenChanges && <a className="badge" href={`#/build/${summary.id}/changes`}>See what changed</a>}
        </div>
      </div>
      <FreshNote build={summary} />
      {mine && <ImportStatus importer={importer} />}
      {saveError && <p className="status bad" role="alert">{saveError}</p>}
      {!!build.warnings.length && <details className="note"><summary>Some parts of this guide could not be read</summary><ul>{build.warnings.map((w) => <li key={w}>{w}</li>)}</ul></details>}
      <div className="layout">
        <nav aria-label="Build sections">
          {[...Map.groupBy(sections, (s) => s.group)].map(([g, list]) => (
            <div key={g}><h2>{g}</h2>{list.map((s) => <a key={s.id} href={`#/build/${summary.id}/${s.id}`} aria-current={s === active ? 'page' : undefined}>{s.title}{s.id === 'changes' && summary.hasUnseenChanges && <i />}</a>)}</div>
          ))}
        </nav>
        <article className="section">
          <div className="section-head"><h2>{active.title}</h2>
            {active.staged && build.stages.length > 1 && <label>Stage<select value={stage.id} onChange={(e) => setStageId(e.target.value)}>{build.stages.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select></label>}
          </div>
          <View key={active.id} />
        </article>
      </div>
    </BuildContext>
  )
}
