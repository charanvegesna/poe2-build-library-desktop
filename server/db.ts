import { DatabaseSync } from 'node:sqlite'
import type { Build, BuildSummary, ImportResult, Progress, SnapshotInfo } from '../shared/types.ts'
import { normalize, type Capture } from '../shared/normalize.ts'

type Row = Record<string, string | number | null>

/** Fields that can differ between two captures without the guide itself having changed. */
function fingerprint(b: Build): string {
  return JSON.stringify(b, (key, value) =>
    ['revision', 'updatedAt', 'publishedAt', 'url', 'icon', 'classIcon', 'tradeUrl', 'warnings', 'links'].includes(key) ? undefined : value)
}

export class Store {
  private db: DatabaseSync
  private cache = new Map<number, Build>()
  private patches = new Map<number, string | null>()

  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS builds (
        id INTEGER PRIMARY KEY, doc_id TEXT NOT NULL UNIQUE, url TEXT NOT NULL, name TEXT NOT NULL, author TEXT NOT NULL,
        class_name TEXT, ascendancy TEXT, class_icon TEXT, updated_at TEXT,
        imported_at TEXT NOT NULL, last_checked_at TEXT NOT NULL, seen_snapshot INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS snapshots (
        id INTEGER PRIMARY KEY, build_id INTEGER NOT NULL REFERENCES builds(id) ON DELETE CASCADE,
        revision INTEGER, updated_at TEXT, captured_at TEXT NOT NULL, raw TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS snapshots_build ON snapshots(build_id, id);
      CREATE TABLE IF NOT EXISTS progress (
        build_id INTEGER PRIMARY KEY REFERENCES builds(id) ON DELETE CASCADE, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS notes (
        build_id INTEGER PRIMARY KEY REFERENCES builds(id) ON DELETE CASCADE, body TEXT NOT NULL, saved_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS wiki_cache (key TEXT PRIMARY KEY, body TEXT NOT NULL, expires_at INTEGER NOT NULL);
    `)
  }
  close() { this.db.close() }

  private row(sql: string, ...p: (string | number | null)[]) { return this.db.prepare(sql).get(...p) as Row | undefined }
  private run(sql: string, ...p: (string | number | null)[]) { return this.db.prepare(sql).run(...p) }

  list(): BuildSummary[] {
    const rows = this.db.prepare(`
      SELECT b.*, COUNT(s.id) AS n, MAX(s.id) AS latest FROM builds b JOIN snapshots s ON s.build_id = b.id
      GROUP BY b.id ORDER BY b.name COLLATE NOCASE`).all() as Row[]
    return rows.map((r) => ({
      id: Number(r.id), url: String(r.url), name: String(r.name), author: String(r.author),
      className: r.class_name as string | null, ascendancy: r.ascendancy as string | null, classIcon: r.class_icon as string | null,
      updatedAt: r.updated_at as string | null, lastCheckedAt: String(r.last_checked_at), importedAt: String(r.imported_at),
      snapshotCount: Number(r.n), hasUnseenChanges: Number(r.latest) > Number(r.seen_snapshot), patch: this.patch(Number(r.latest)),
    }))
  }
  /** Read from the stored capture, so it also works for builds saved before the app knew about patches. */
  private patch(snapshotId: number): string | null {
    if (!this.patches.has(snapshotId)) {
      const r = this.row(`SELECT json_extract(t.value, '$.name') AS name FROM snapshots s, json_each(s.raw, '$.doc.tags.data') t
        WHERE s.id = ? AND t.type = 'object' AND json_extract(t.value, '$.groupSlug') = 'patch'`, snapshotId)
      this.patches.set(snapshotId, typeof r?.name === 'string' ? r.name.slice(0, 60) : null)
    }
    return this.patches.get(snapshotId)!
  }

  idForUrl(url: string): number | null {
    return (this.row('SELECT id FROM builds WHERE url = ?', url)?.id as number | undefined) ?? null
  }

  snapshots(buildId: number): SnapshotInfo[] {
    return (this.db.prepare('SELECT id, revision, updated_at, captured_at FROM snapshots WHERE build_id = ? ORDER BY id DESC').all(buildId) as Row[])
      .map((r) => ({ id: Number(r.id), revision: r.revision as number | null, updatedAt: r.updated_at as string | null, capturedAt: String(r.captured_at) }))
  }

  /** Raw captures are stored; the readable form is rebuilt on load so parser fixes apply to old builds. */
  snapshot(buildId: number, snapshotId: number): Build | null {
    const hit = this.cache.get(snapshotId)
    const r = this.row('SELECT raw FROM snapshots WHERE id = ? AND build_id = ?', snapshotId, buildId)
    if (!r) return null
    if (hit) return hit
    const build = normalize(JSON.parse(String(r.raw)) as Capture)
    this.cache.set(snapshotId, build)
    return build
  }

  import(capture: Capture, now = new Date().toISOString()): ImportResult {
    const build = normalize(capture) // throws before anything is written
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const existing = this.row('SELECT id FROM builds WHERE doc_id = ?', build.docId)
      let id: number, status: ImportResult['status']
      const meta = [capture.url, build.name, build.author.name, build.className, build.ascendancy, build.classIcon, build.updatedAt, now] as const
      if (existing) {
        id = Number(existing.id)
        const latest = this.snapshots(id)[0]
        const old = latest && this.snapshot(id, latest.id)
        status = old && fingerprint(old) === fingerprint(build) ? 'unchanged' : 'updated'
        this.run(`UPDATE builds SET url=?, name=?, author=?, class_name=?, ascendancy=?, class_icon=?, updated_at=?, last_checked_at=? WHERE id=?`, ...meta, id)
      } else {
        status = 'created'
        id = Number(this.run(`INSERT INTO builds (url, name, author, class_name, ascendancy, class_icon, updated_at, last_checked_at, doc_id, imported_at)
          VALUES (?,?,?,?,?,?,?,?,?,?)`, ...meta, build.docId, now).lastInsertRowid)
      }
      if (status !== 'unchanged') {
        const sid = Number(this.run('INSERT INTO snapshots (build_id, revision, updated_at, captured_at, raw) VALUES (?,?,?,?,?)',
          id, build.revision, build.updatedAt, now, JSON.stringify(capture)).lastInsertRowid)
        if (status === 'created') this.run('UPDATE builds SET seen_snapshot = ? WHERE id = ?', sid, id)
      }
      this.db.exec('COMMIT')
      return { id, status, name: build.name }
    } catch (e) { this.db.exec('ROLLBACK'); throw e }
  }

  markSeen(id: number) {
    this.run('UPDATE builds SET seen_snapshot = (SELECT MAX(id) FROM snapshots WHERE build_id = ?) WHERE id = ?', id, id)
  }
  remove(id: number): boolean { return this.run('DELETE FROM builds WHERE id = ?', id).changes > 0 }
  exists(id: number): boolean { return !!this.row('SELECT 1 AS x FROM builds WHERE id = ?', id) }

  progress(id: number): Progress {
    const r = this.row('SELECT data FROM progress WHERE build_id = ?', id)
    return r ? JSON.parse(String(r.data)) as Progress : { stageId: null, level: null, done: [] }
  }
  saveProgress(id: number, p: Progress) {
    this.run('INSERT INTO progress VALUES (?,?) ON CONFLICT(build_id) DO UPDATE SET data = excluded.data', id, JSON.stringify(p))
  }
  notes(id: number): string { return String(this.row('SELECT body FROM notes WHERE build_id = ?', id)?.body ?? '') }
  saveNotes(id: number, body: string) {
    this.run('INSERT INTO notes VALUES (?,?,?) ON CONFLICT(build_id) DO UPDATE SET body = excluded.body, saved_at = excluded.saved_at', id, body, new Date().toISOString())
  }

  cached(key: string, allowStale = false): string | null {
    const r = this.row('SELECT body, expires_at FROM wiki_cache WHERE key = ?', key)
    return r && (allowStale || Number(r.expires_at) > Date.now()) ? String(r.body) : null
  }
  cachePut(key: string, body: string, ttlMs: number) {
    this.run('INSERT INTO wiki_cache VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET body = excluded.body, expires_at = excluded.expires_at', key, body, Date.now() + ttlMs)
  }
}
