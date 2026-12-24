import { BrowserWindow, session, shell, WebContentsView, type Session, type WebContents } from 'electron'
import type { BrowseState, ImportEvent } from '../shared/desktop.ts'
import type { ImportResult } from '../shared/types.ts'
import { parseBuildUrl } from '../shared/url.ts'
import { capturePage, type CaptureResult } from './capture.ts'
import { ORIGIN } from '../server/app.ts'
import type { Library } from './library.ts'

const HOME = 'https://mobalytics.gg/poe-2/builds'
const ASK_FOR_HELP_MS = 30_000
const GIVE_UP_MS = 180_000
const BAR = 54
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const hostOf = (url: string) => { try { const u = new URL(url); return u.protocol === 'https:' ? u.hostname : null } catch { return null } }
export const isMobalytics = (url: string) => /^(www\.)?mobalytics\.gg$/.test(hostOf(url) ?? '')
export const openOutside = (url: string) => { if (hostOf(url)) void shell.openExternal(url) }

/** Mobalytics pages get their own storage and no access to the app or the computer. */
let guideSession: Session | null = null
const mayDownload = new Set<WebContents>()
function pages(): Session {
  if (guideSession) return guideSession
  const s = session.fromPartition('persist:mobalytics')
  s.setPermissionRequestHandler((_wc, permission, allow) => allow(permission === 'fullscreen' || permission === 'clipboard-sanitized-write'))
  s.on('will-download', (e, _item, wc) => { if (!wc || !mayDownload.has(wc)) e.preventDefault() })
  return (guideSession = s)
}

async function capture(wc: WebContents): Promise<CaptureResult> {
  // The frame's own method is used because webContents.executeJavaScript waits for every ad to finish loading.
  // It never settles if the page reloads at the wrong moment, hence the time limit; callers try again.
  try {
    const read = wc.mainFrame.executeJavaScript(`(${capturePage})()`) as Promise<CaptureResult | undefined>
    return (await Promise.race([read, sleep(5000)]) as CaptureResult | undefined) ?? { state: 'waiting' }
  } catch { return { state: 'waiting' } }
}

const active = new Set<string>()
/**
 * Loads the guide in a hidden window and reads it once it is there. If the site shows its own check,
 * the window is brought forward for the person to deal with; nothing here interacts with it.
 */
export async function importBuild(library: Library, url: string, report: (e: ImportEvent) => void): Promise<void> {
  if (active.has(url)) return report({ type: 'failed', url, error: 'This build is already being imported.' })
  active.add(url)
  const w = new BrowserWindow({
    show: false, width: 1200, height: 850, title: 'Mobalytics', autoHideMenuBar: true,
    webPreferences: { session: pages(), sandbox: true, contextIsolation: true },
  })
  w.removeMenu()
  w.webContents.setAudioMuted(true)
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  w.webContents.on('will-navigate', (e) => { if (!isMobalytics(e.url)) e.preventDefault() })
  let keep = false
  try {
    report({ type: 'progress', url, stage: 'opening' })
    let failed = ''
    w.webContents.on('did-fail-load', (_e, code, text, _url, main) => { if (main && code !== -3) failed = text })
    w.webContents.on('did-start-navigation', (e) => { if (e.isMainFrame) failed = '' })
    void w.loadURL(url).catch(() => {})
    const start = Date.now()
    let asked = false, empty = 0
    while (Date.now() - start < GIVE_UP_MS) {
      await sleep(400)
      if (w.isDestroyed()) throw new Error('The Mobalytics window was closed before the build finished loading.')
      if (failed) throw new Error(`Mobalytics could not be reached (${failed}). Check your internet connection and try again.`)
      const r = await capture(w.webContents)
      if (r.state === 'ok') {
        report({ type: 'progress', url, stage: 'saving' })
        return report({ type: 'done', url, result: await library.save({ ...r.capture, url }) })
      }
      // A finished page without a guide gets a few more tries before it counts as a failure.
      empty = r.state === 'none' ? empty + 1 : 0
      if (empty >= 12) { keep = true; throw new Error('No build guide was found on that page. The page was left open so you can look.') }
      if (!asked && Date.now() - start > ASK_FOR_HELP_MS && !w.isDestroyed()) {
        asked = true
        report({ type: 'progress', url, stage: 'needs-you' })
        w.show()
      }
    }
    keep = true
    throw new Error('Mobalytics did not finish loading within 3 minutes. The page was left open.')
  } catch (e) {
    report({ type: 'failed', url, error: (e as Error).message })
  } finally {
    active.delete(url)
    if (!w.isDestroyed()) { if (keep) w.show(); else w.destroy() }
  }
}

/** The Browse guides window: Mobalytics below, our toolbar on top. */
export class Browser {
  private window: BrowserWindow | null = null
  private view: WebContentsView | null = null
  private message: BrowseState['message'] = null
  private saving = false
  private lastInput = 0
  private library: Library
  private preload: string
  private icon: string
  private changed: (openId: number | null) => void

  constructor(library: Library, preload: string, icon: string, changed: (openId: number | null) => void) {
    this.library = library; this.preload = preload; this.icon = icon; this.changed = changed
  }

  owns(wc: WebContents) { return this.window?.webContents === wc }

  open(url = HOME) {
    if (this.window && this.view) {
      if (url !== HOME) void this.view.webContents.loadURL(url).catch(() => {})
      if (this.window.isMinimized()) this.window.restore()
      return this.window.focus()
    }
    const w = this.window = new BrowserWindow({
      width: 1300, height: 900, minWidth: 700, minHeight: 400, title: 'Browse guides', backgroundColor: '#1b1e24', icon: this.icon,
      webPreferences: { preload: this.preload, sandbox: true, contextIsolation: true },
    })
    w.removeMenu()
    const view = this.view = new WebContentsView({ webPreferences: { session: pages(), sandbox: true, contextIsolation: true } })
    const wc = view.webContents
    w.contentView.addChildView(view)
    const place = () => { const [width, height] = w.getContentSize(); view.setBounds({ x: 0, y: BAR, width, height: Math.max(0, height - BAR) }) }
    place(); w.on('resize', place)
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.webContents.on('did-finish-load', () => this.push())
    void w.loadURL(`${ORIGIN}/browse.html`)

    // Only a click or key press may open something in the normal browser, so ads can't do it by themselves.
    wc.on('input-event', (_e, input) => { if (/^(mouseDown|rawKeyDown|keyDown)$/.test(input.type)) this.lastInput = Date.now() })
    const asked = () => Date.now() - this.lastInput < 1500
    wc.setWindowOpenHandler(({ url: to }) => {
      if (asked()) { if (isMobalytics(to)) void wc.loadURL(to).catch(() => {}); else openOutside(to) }
      return { action: 'deny' }
    })
    wc.on('will-navigate', (e) => { if (!isMobalytics(e.url)) { e.preventDefault(); if (asked()) openOutside(e.url) } })
    for (const event of ['did-navigate', 'did-navigate-in-page'] as const) wc.on(event as 'did-navigate', () => { this.message = null; this.push() })
    wc.on('did-start-loading', () => this.push())
    wc.on('did-stop-loading', () => this.push())
    wc.on('dom-ready', () => void this.refreshIfSaved())
    wc.on('before-input-event', (e, k) => {
      if (k.type !== 'keyDown') return
      const mod = k.control || k.meta
      if (mod && k.key.toLowerCase() === 's') { e.preventDefault(); void this.save() }
      if ((mod && k.key.toLowerCase() === 'r') || k.key === 'F5') { e.preventDefault(); wc.reload() }
      if (k.alt && k.key === 'ArrowLeft') { e.preventDefault(); wc.navigationHistory.goBack() }
      if (k.alt && k.key === 'ArrowRight') { e.preventDefault(); wc.navigationHistory.goForward() }
    })
    mayDownload.add(wc)
    w.on('closed', () => { mayDownload.delete(wc); wc.close(); this.window = null; this.view = null; this.message = null; this.saving = false })
    void wc.loadURL(url).catch(() => {})
  }

  act(action: unknown) {
    const wc = this.view?.webContents
    if (!wc) return
    if (action === 'back') wc.navigationHistory.goBack()
    if (action === 'forward') wc.navigationHistory.goForward()
    if (action === 'reload') wc.reload()
    if (action === 'save') void this.save()
    if (action === 'ready') this.push()
  }

  private push() {
    const wc = this.view?.webContents
    if (!wc || !this.window || this.window.isDestroyed() || wc.isDestroyed()) return
    const url = wc.getURL()
    const state: BrowseState = {
      url, canBack: wc.navigationHistory.canGoBack(), canForward: wc.navigationHistory.canGoForward(),
      loading: wc.isLoadingMainFrame(), isBuild: parseBuildUrl(url) !== null, saving: this.saving, message: this.message,
    }
    this.window.webContents.send('browse-state', state)
  }
  private say(text: string, kind: 'good' | 'bad' = 'good') { this.message = { text, kind }; this.push() }

  private async save() {
    const wc = this.view?.webContents, url = parseBuildUrl(wc?.getURL() ?? '')
    if (!wc || !url || this.saving) return
    this.saving = true; this.message = null; this.push()
    try {
      let r = await capture(wc)
      // After moving between pages inside the site, the loaded data is still the first page's. Loading it again fixes that.
      if (r.state === 'stale') wc.reload()
      const start = Date.now()
      while (r.state !== 'ok' && Date.now() - start < 30_000) {
        await sleep(400)
        if (wc.isDestroyed()) return
        if (parseBuildUrl(wc.getURL()) !== url) throw new Error('You left the guide before it was saved.')
        r = await capture(wc)
      }
      if (r.state !== 'ok') throw new Error('No build guide was found on this page.')
      const result = await this.library.save({ ...r.capture, url })
      this.say({ created: 'Saved to your library', updated: 'Saved the new version', unchanged: 'You already have the latest version' }[result.status])
      this.changed(result.id)
    } catch (e) { this.say((e as Error).message, 'bad') } finally { this.saving = false; this.push() }
  }

  /** Visiting a build you already saved refreshes it. Builds you haven't saved are left alone. */
  private async refreshIfSaved() {
    const wc = this.view?.webContents, url = parseBuildUrl(wc?.getURL() ?? '')
    if (!wc || !url || this.saving || this.library.idForUrl(url) === null) return
    let r = await capture(wc)
    for (let i = 0; i < 10 && r.state === 'waiting'; i++) { await sleep(400); if (wc.isDestroyed()) return; r = await capture(wc) }
    if (r.state !== 'ok' || this.saving || parseBuildUrl(wc.getURL()) !== url) return
    try {
      const result: ImportResult = await this.library.save({ ...r.capture, url })
      this.say(result.status === 'updated' ? 'This guide changed. Your copy was updated' : 'Your saved copy is up to date')
      this.changed(null)
    } catch (e) { this.say((e as Error).message, 'bad') }
  }
}
