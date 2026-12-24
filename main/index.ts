import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Menu, screen, session, shell, type IpcMainEvent, type Rectangle } from 'electron'
import type { ImportEvent } from '../shared/desktop.ts'
import { parseBuildUrl } from '../shared/url.ts'
import { ORIGIN } from '../server/app.ts'
import { Store } from '../server/db.ts'
import { Browser, importBuild, isMobalytics, openOutside } from './guide.ts'
import { openLibrary, registerScheme } from './library.ts'

const root = app.getAppPath()
const preload = join(root, 'build/preload.cjs'), icon = join(root, 'data/icon.png')
// The folder name stays the same whether the app is installed or run from the project. Tests pass their own.
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', join(app.getPath('appData'), 'poe2-build-library'))
const home = app.getPath('userData')

registerScheme()
if (app.requestSingleInstanceLock()) void app.whenReady().then(start)
else app.quit()

const sizeFile = join(home, 'window.json')
function savedSize(): Partial<Rectangle> & { maximized?: boolean } {
  try {
    const s = JSON.parse(readFileSync(sizeFile, 'utf8')) as Rectangle & { maximized: boolean }
    const area = screen.getDisplayMatching(s).workArea
    // A position on a screen that is no longer connected would hide the window.
    const visible = s.x < area.x + area.width - 100 && s.x + s.width > area.x + 100 && s.y >= area.y - 20 && s.y < area.y + area.height - 100
    return visible ? s : { width: s.width, height: s.height, maximized: s.maximized }
  } catch { return {} }
}

function start() {
  let store: Store
  try {
    mkdirSync(home, { recursive: true })
    store = new Store(join(home, 'builds.db'))
  } catch (e) {
    dialog.showErrorBox('Your library could not be opened', `${join(home, 'builds.db')}\n\n${(e as Error).message}`)
    return app.quit()
  }
  const library = openLibrary(store, { treeFile: join(root, 'data/tree.json'), clientDir: join(root, 'client/dist'), onError: (e) => console.error(e) })
  session.defaultSession.setPermissionRequestHandler((_wc, permission, allow) => allow(permission === 'clipboard-sanitized-write'))

  const { maximized, ...size } = savedSize()
  const main = new BrowserWindow({
    width: 1400, height: 900, ...size, minWidth: 480, minHeight: 400, title: 'PoE2 Build Library', backgroundColor: '#131519', icon,
    webPreferences: { preload, sandbox: true, contextIsolation: true },
  })
  if (maximized) main.maximize()
  main.on('close', () => { try { writeFileSync(sizeFile, JSON.stringify({ ...main.getNormalBounds(), maximized: main.isMaximized() })) } catch { /* only the size is lost */ } })
  main.on('closed', () => app.quit())
  app.on('second-instance', () => { if (main.isMinimized()) main.restore(); main.focus() })

  const browser = new Browser(library, preload, icon, (openId) => {
    if (!main.isDestroyed()) main.webContents.send('library-changed', openId)
  })
  main.webContents.setWindowOpenHandler(({ url }) => { if (isMobalytics(url)) browser.open(url); else openOutside(url); return { action: 'deny' } })
  main.webContents.on('will-navigate', (e) => { if (!e.url.startsWith(`${ORIGIN}/`)) e.preventDefault() })

  const fromApp = (e: IpcMainEvent) => e.senderFrame !== null && e.senderFrame.url.startsWith(`${ORIGIN}/`) && (e.sender === main.webContents || browser.owns(e.sender))
  ipcMain.on('import', (e, input: unknown) => {
    if (!fromApp(e)) return
    const report = (event: ImportEvent) => { if (!main.isDestroyed()) main.webContents.send('import-event', event) }
    const url = parseBuildUrl(String(input))
    if (!url) return report({ type: 'failed', url: String(input), error: 'That is not a Mobalytics PoE2 build link.' })
    void importBuild(library, url, report)
  })
  ipcMain.on('browse', (e) => { if (fromApp(e)) browser.open() })
  ipcMain.on('toolbar', (e, action: unknown) => { if (fromApp(e)) browser.act(action) })

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [
      { label: 'Browse guides', accelerator: 'CmdOrCtrl+B', click: () => browser.open() },
      { label: 'Open library folder', click: () => void shell.openPath(home) },
      { type: 'separator' }, { role: 'quit' },
    ] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
  ]))
  let closed = false
  app.on('will-quit', () => { if (!closed) { closed = true; store.close() } })
  void main.loadURL(`${ORIGIN}/index.html`)
}
