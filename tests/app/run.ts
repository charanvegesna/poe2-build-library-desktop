/**
 * Drives the real desktop app against a local stand-in for mobalytics.gg. Never contacts the real site.
 * Usage: npm run test:app [-- path/to/packaged/app]
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:https'
import { createServer as tcp, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { load } from '../fixtures.ts'

const root = join(import.meta.dirname, '../..')
const packaged = process.argv[2]
const temp = mkdtempSync(join(tmpdir(), 'poe2-app-test-'))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
let failures = 0
const check = (name: string, ok: unknown, extra: unknown = '') => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra) }

// ---------- the stand-in site ----------
const site = { changed: false, stuck: true }
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(temp, 'k.pem'), '-out', join(temp, 'c.pem'), '-days', '2', '-subj', '/CN=mobalytics.gg'], { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } })
const guide = (id: string) => {
  const { doc } = load('gemling')
  doc.id = `id-${id}`; doc.data.name = `Guide ${id}`; doc.comments = { secret: 1 }
  if (site.changed && id === 'slow') doc.data.buildVariants.values[0].passiveTree.mainTree.selectedSlugs.pop()
  const state = JSON.stringify({ accountStore: { token: 'x' }, poe2State: { a: { d: doc } } }).replace(/</g, '\\u003c')
  return `<!doctype html><title>${id}</title><script>window.__PRELOADED_STATE__=${state}</script><a id=next href="/poe-2/builds/other">next</a>`
}
const WAIT = '<title>Just a moment...</title><script>setTimeout(()=>location.reload(),1000)</script>'
const server = createServer({ key: readFileSync(join(temp, 'k.pem')), cert: readFileSync(join(temp, 'c.pem')) }, (q, r) => {
  r.setHeader('content-type', 'text/html')
  const id = q.url!.split('?')[0].split('/').pop()!
  if (id === 'stuck' && site.stuck) return r.end(WAIT)
  if (id === 'slow' && !q.headers.cookie) { r.setHeader('set-cookie', 'ok=1; path=/'); return r.end(WAIT) }
  if (id === 'empty' || id === 'builds') return r.end('<title>Nothing</title>nothing here')
  if (id === 'never') return void r.write('<title>Loading</title>')
  r.end(guide(id))
})
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
const port = (server.address() as AddressInfo).port

// ---------- driving the app ----------
const freePort = () => new Promise<number>((r) => { const s = tcp().listen(0, '127.0.0.1', () => { const p = (s.address() as AddressInfo).port; s.close(() => r(p)) }) })
class Page {
  private n = 0; private waiting = new Map<number, (m: any) => void>()
  private ws: WebSocket
  private constructor(ws: WebSocket) { this.ws = ws; ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); this.waiting.get(m.id)?.(m); this.waiting.delete(m.id) }
    ws.onclose = () => { for (const done of this.waiting.values()) done({}); this.waiting.clear() } // the app may quit before it answers
  }
  static open = (url: string) => new Promise<Page>((ok, no) => { const ws = new WebSocket(url); ws.onopen = () => ok(new Page(ws)); ws.onerror = () => no(new Error('no connection')) })
  send = (method: string, params = {}) => new Promise<any>((ok) => { const id = ++this.n; this.waiting.set(id, ok); this.ws.send(JSON.stringify({ id, method, params })) })
  async js(expression: string): Promise<any> {
    const m = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
    if (m.result?.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description ?? 'page error')
    return m.result?.result?.value
  }
  async until(expression: string, ms = 12_000) { const t = Date.now(); while (Date.now() - t < ms) { if (await this.js(expression).catch(() => false)) return true; await sleep(100) } return false }
  type = (selector: string, value: string, submit = false) => this.js(`(()=>{const i=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(Object.getPrototypeOf(i),'value').set.call(i,${JSON.stringify(value)});i.dispatchEvent(new Event('input',{bubbles:true}));${submit ? 'setTimeout(()=>i.form.requestSubmit(),50)' : ''}})()`)
}
class App {
  child!: ChildProcess; port = 0; log = ''
  dir: string
  constructor(name: string) { this.dir = join(temp, name) }
  async start() {
    this.port = await freePort()
    const args = [`--user-data-dir=${this.dir}`, `--remote-debugging-port=${this.port}`, '--remote-allow-origins=*', '--ignore-certificate-errors', `--host-resolver-rules=MAP mobalytics.gg:443 127.0.0.1:${port}, MAP cdn.mobalytics.gg ~NOTFOUND`, ...(process.env.APP_ARGS?.split(' ') ?? [])]
    const command = packaged ?? String((await import('electron')).default)
    this.child = spawn(command, packaged ? args : [root, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    for (const s of [this.child.stdout!, this.child.stderr!]) s.on('data', (d) => { this.log += d })
    const page = await this.page('app://library/index.html', 30_000)
    if (!page) throw new Error(`The app did not start.\n${this.log.slice(-1500)}`)
    await page.until(`!!document.querySelector('.top')`)
    return page
  }
  targets = async () => (await (await fetch(`http://127.0.0.1:${this.port}/json/list`)).json()) as { url: string; type: string; webSocketDebuggerUrl: string }[]
  async page(url: string, ms = 10_000) {
    const t = Date.now()
    while (Date.now() - t < ms) {
      const hit = (await this.targets().catch(() => [])).find((x) => x.type === 'page' && x.url.startsWith(url))
      if (hit) return Page.open(hit.webSocketDebuggerUrl)
      await sleep(150)
    }
    return null
  }
  async stop() {
    const gone = new Promise((r) => this.child.once('exit', r))
    const page = await this.page('app://library/index.html', 1000)
    await page?.js('window.close()').catch(() => {})
    const clean = await Promise.race([gone.then(() => true), sleep(8000).then(() => false)])
    if (!clean) this.child.kill('SIGKILL')
    return clean
  }
}
const list = (p: Page) => p.js(`fetch('/api/builds').then(r=>r.json())`)
const link = (id: string) => `mobalytics.gg/poe-2/builds/${id}`

/** A check page that does not clear by itself: the window must appear, and the import must go on afterwards. */
async function needsPerson() {
  const app = new App('stuck'), p = await app.start()
  await p.type('main #build-url', link('stuck'), true)
  const g = await app.page('https://mobalytics.gg/')
  check('the guide loads out of sight at first', await g?.js('document.visibilityState') === 'hidden' || !(await p.js(`/just opened/.test(document.body.innerText)`)))
  check('after 30 s the person is asked to help', await p.until(`/asking for a check/.test(document.querySelector('main [role=status]')?.textContent)`, 40_000))
  const shown = await app.page('https://mobalytics.gg/')
  check('the guide window is visible then', await shown?.until(`document.visibilityState==='visible'`, 4000))
  site.stuck = false
  check('the import continues after the check', await p.until(`/Guide stuck/.test(document.querySelector('h1')?.textContent)`), await p.js('document.body.innerText.slice(0,300)'))
  await app.stop()
}

async function everythingElse() {
  const app = new App('main')
  let p = await app.start()
  await p.send('Emulation.setFocusEmulationEnabled', { enabled: true }) // copying needs focus, which other windows may take
  check('starts with an empty library', (await list(p)).length === 0 && await p.until(`/Import your first build/.test(document.body.innerText)`))
  const write = await p.js(`(async()=>{const out=[];for(const [m,b] of [['PUT','{"notes":"x"}'],['DELETE',undefined]]){try{const r=await fetch('/api/builds/999'+(m==='PUT'?'/notes':''),{method:m,body:b,headers:b?{'content-type':'application/json'}:{}});out.push(m+' '+r.status+' '+(await r.text()).slice(0,120))}catch(e){out.push(m+' '+e.message)}}return out})()`)
  check('writes reach the library', write.every((w: string) => / 404 /.test(w)), write)
  check('pages have no Node access', await p.js(`typeof require==='undefined'&&typeof process==='undefined'`))
  const alert = `document.querySelector('main [role=alert]')?.textContent`
  await p.type('main #build-url', 'https://evil.com/poe-2/builds/x', true)
  check('a bad link is explained', await p.until(`/not a Mobalytics/.test(${alert})`))
  await p.type('main #build-url', link('slow') + '?x=1', true)
  check('import waits out a check page and opens the build', await p.until(`location.hash.startsWith('#/build/')&&/Guide slow/.test(document.querySelector('h1')?.textContent)`), await p.js('document.body.innerText.slice(0,300)'))
  await sleep(300)
  check('the guide window is closed afterwards', !(await app.targets()).some((t) => t.url.includes('mobalytics')))
  const id = Number(await p.js(`location.hash.split('/')[2]`))
  check('nothing private is stored', !/secret|token/.test(await p.js(`fetch('/api/builds/${id}').then(r=>r.text())`)))
  const again = async (name: string, want: string) => { await p.js(`document.querySelector('.actions .primary').click()`); check(name, await p.until(`${want}.test(document.querySelector('main > .status')?.textContent)`)); await sleep(300) }
  await again('re-check without a change', '/already have the latest/')
  site.changed = true
  await again('re-check finds the change', '/guide changed/')
  await p.js(`location.hash='#/build/${id}/changes'`)
  check('changes are listed and the badge clears', await p.until(`document.querySelectorAll('.change-group .removed').length===1&&!document.querySelector('.actions .badge')`), await p.js(`document.querySelector('.actions').innerText+' | '+document.querySelector('.section').innerText`))

  check('a guide from before the current patch is marked outdated', await p.until(`/^Outdated\\./.test(document.querySelector('.note.fresh')?.textContent)`, 3000), await p.js(`document.querySelector('.build-head').innerText`))
  // every section draws something
  const ids: string[] = await p.js(`[...document.querySelectorAll('nav a')].map(a=>a.getAttribute('href'))`)
  const blank: string[] = []
  for (const h of ids) { await p.js(`location.hash=${JSON.stringify(h)}`); if (!await p.until(`document.querySelector('.section').innerText.length>25`, 3000)) blank.push(h) }
  check(`all ${ids.length} sections open`, ids.length >= 14 && !blank.length, blank)
  await p.js(`location.hash='#/build/${id}/tree'`)
  check('the passive tree is drawn', await p.until(`(()=>{const c=document.querySelector('.tree canvas');const d=c?.getContext('2d').getImageData(0,0,c.width,c.height).data;if(!d)return false;for(let i=0;i<d.length;i+=4)if(d[i]===224&&d[i+1]===180&&d[i+2]===88)return true})()`))
  await p.js(`location.hash='#/build/${id}/gear'`); await p.until(`!!document.querySelector('.board .slot-item')`)
  const spot = await p.js(`(()=>{const b=document.querySelector('.board .slot-item');b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,name:b.getAttribute('aria-label').split(': ')[1]}})()`)
  await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: spot.x, y: spot.y })
  check('hovering equipment shows the item', await p.until(`(()=>{const t=document.querySelector('.item-tip');if(!t||t.querySelector('h4').textContent!==${JSON.stringify(spot.name)})return false;const r=t.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight})()`, 4000), spot)
  await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 })
  check('the item text goes away again', await p.until(`!document.querySelector('.item-tip')`, 3000))
  check('tree pictures load', await p.js(`(async()=>{const i=new Image();i.src='/tree-art.webp';await i.decode();const a=await fetch('/tree-art.json').then(r=>r.json());return i.width>1000&&Object.keys(a).length>500})().catch(e=>String(e))`) === true)
  // My gear
  const choose = (selector: string, value: string) => p.js(`(()=>{const s=document.querySelector(${JSON.stringify(selector)});s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  const press = (selector: string, start: string) => p.js(`[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>(b.getAttribute('aria-label')??b.textContent).startsWith(${JSON.stringify(start)})).click()`)
  const boots = 'Item Class: Boots\nRarity: Rare\nDusk Step\nBound Sandals\n--------\nRequires: Level 50\n--------\nItem Level: 60\n--------\n25% increased Movement Speed\n+28% to Fire Resistance'
  await p.js(`location.hash='#/build/${id}/upgrades'`); await p.until(`!!document.querySelector('.mygear')`)
  await p.type('#my-level', '52'); await press('.board button', 'Boots')
  check('recommends things to wear for the level', await p.until(`/Boots/.test(document.querySelector('.advice h3').textContent)&&document.querySelectorAll('.advice .recs li').length>3`), await p.js(`document.querySelector('.advice')?.innerText`))
  await press('.advice button', 'Add what you wear'); await p.until(`!!document.querySelector('#item-text')`)
  await p.type('#item-text', 'Rarity: Normal\nIron Ring\n--------\nItem Level: 3')
  check('an item for another slot is refused', await p.until(`/does not fit the boots slot/.test(document.querySelector('.editor [role=alert]')?.textContent)&&document.querySelector('.editor .end .primary').disabled`, 3000))
  await p.type('#item-text', boots); await p.until(`!document.querySelector('.editor .end .primary').disabled`); await press('.editor button', 'Save item')
  check('a pasted item appears on the board', await p.until(`!document.querySelector('.editor')&&/Dusk Step/.test(document.querySelector('.board .slot-item')?.getAttribute('aria-label'))&&/Dusk Step/.test(document.querySelector('.wear')?.textContent)`, 4000))
  await p.js(`location.hash='#/build/${id}/resists'`); await p.until(`!!document.querySelector('.resists')`)
  const fire = `document.querySelector('.resist-table tfoot td:nth-child(3)').textContent`, pick = `select[aria-label="Item for Boots"]`
  const extra = await p.js(`(()=>{const c=[...document.querySelectorAll('.resist-table tbody tr')].find(r=>r.cells[0].textContent==='Passives').cells[2].textContent;return Number(c)||0})()`)
  const shows = (n: number) => p.until(`${fire}===${JSON.stringify(`${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}%`)}`, 3000)
  await choose('#my-act', '4'); check('resistances count my item and the act', await shows(28 - 30 + extra), await p.js(fire))
  await choose(pick, 'none'); check('taking the item out changes the total', await shows(-30 + extra), await p.js(fire))
  await choose(pick, 'mine'); await choose('#my-act', '1'); check('changing the act changes the total', await shows(28 + extra), await p.js(fire))
  await p.js(`location.hash='#/build/${id}/stats'`)
  check('stats to look for mark what I have', await p.until(`/You have 25% increased Movement Speed/.test(document.querySelector('.section').innerText)`, 4000), await p.js(`document.querySelector('.section').innerText.slice(0,600)`))

  await p.js(`location.hash='#/build/${id}/resources'`); await p.until(`!!document.querySelector('.section input[readonly]')`)
  await p.js(`document.querySelector('.section .row button').click()`)
  check('copy buttons work', await p.until(`/copied\\./.test(document.querySelector('.section').innerText)`, 3000), await p.js(`document.querySelector('.section').innerText`))

  await p.js(`location.hash='#/build/${id}/skills'`); await p.until(`!!document.querySelector('.skills .tick input')`); await p.js(`document.querySelector('.skills .tick input').click()`)
  await p.js(`location.hash='#/build/${id}/notes'`); await p.until(`!!document.querySelector('#notes')`); await p.type('#notes', 'buy boots'); await sleep(1000)

  await p.js(`location.hash='#/'`); await p.until(`!!document.querySelector('main #build-url')`)
  await p.type('main #build-url', link('never'), true)
  const hanging = await app.page('https://mobalytics.gg/poe-2/builds/never'); await hanging?.send('Page.close')
  check('closing the guide window is explained', await p.until(`/window was closed/.test(${alert})`))
  await p.type('main #build-url', link('empty'), true)
  check('a page without a guide is explained', await p.until(`/No build guide was found/.test(${alert})`, 15_000))
  await (await app.page('https://mobalytics.gg/poe-2/builds/empty'))?.send('Page.close')

  // Browse guides
  await p.js(`document.querySelector('.browse').click()`)
  const bar = await app.page('app://library/browse.html'), site1 = await app.page('https://mobalytics.gg/poe-2/builds')
  check('Browse guides opens with Save off', !!bar && !!site1 && await bar.until(`!!document.querySelector('.where')?.textContent&&document.querySelector('.browse-bar .primary').disabled`))
  // The address must arrive even when the toolbar is slower to start than the page below it.
  await bar!.send('Emulation.setCPUThrottlingRate', { rate: 6 })
  let unfilled = 0
  for (let i = 0; i < 8; i++) { await bar!.send('Page.reload'); await sleep(150); if (!await bar!.until(`!!document.querySelector('.where')?.textContent`, 1500)) unfilled++ }
  await bar!.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  check('a slow toolbar still gets the address', unfilled === 0, `${unfilled} of 8 stayed blank`)
  const visit = async (g: string) => { await site1!.js(`location.href='https://${link(g)}'`).catch(() => {}); await bar!.until(`document.querySelector('.where').textContent.endsWith('/${g}')`) }
  await visit('fresh'); await sleep(800)
  check('visiting an unsaved guide sends nothing', (await list(p)).length === 1)
  await bar!.until(`!document.querySelector('.browse-bar .primary').disabled`); await bar!.js(`document.querySelector('.browse-bar .primary').click()`)
  check('Save this build saves it and opens it', await bar!.until(`/Saved to your library/.test(document.body.innerText)`) && await p.until(`/Guide fresh/.test(document.querySelector('h1')?.textContent)`))
  await site1!.js(`history.pushState({},'','/poe-2/builds/other')`); await bar!.until(`document.querySelector('.where').textContent.endsWith('/other')`)
  await bar!.js(`document.querySelector('.browse-bar .primary').click()`)
  check('saving after in-page navigation saves the right guide', await p.until(`/Guide other/.test(document.querySelector('h1')?.textContent)`), (await list(p)).map((b: any) => b.name))
  const count = async () => (await list(p)).find((b: any) => b.id === id).snapshotCount
  const before = await count(); site.changed = false; await visit('slow')
  check('visiting a saved guide refreshes it', await bar!.until(`/This guide changed/.test(document.body.innerText)`) && await count() === before + 1)
  check('Mobalytics pages cannot reach the app', await site1!.js(`(async()=>{
    const no=(f)=>f.then(()=>false,()=>true)
    const image=await new Promise(r=>{const i=new Image();i.onload=()=>r(false);i.onerror=()=>r(true);i.src='app://library/icon.svg'})
    const post=await no(fetch('app://library/api/builds/${id}/seen',{method:'POST',mode:'no-cors'}))
    const get=await no(fetch('app://library/api/builds',{mode:'no-cors'}))
    return typeof window.desktop==='undefined'&&image&&post&&get})()`))

  check('quits cleanly', await app.stop(), app.log.slice(-500))
  p = await app.start()
  const kept = await p.js(`fetch('/api/builds/${id}').then(r=>r.json())`)
  check('builds, ticks and notes survive a restart', (await list(p)).length === 3 && kept.notes === 'buy boots' && kept.progress.done.length === 1, JSON.stringify({ builds: (await list(p)).map((b: any) => [b.id, b.name]), notes: kept.notes, progress: kept.progress }))
  check('my gear survives a restart', kept.progress.gear?.boots === boots && kept.progress.act === 1 && kept.progress.level === 52 && kept.progress.resist?.picks.boots === 'mine', JSON.stringify(kept.progress))
  await p.js(`document.querySelector('.burger').click()`); await p.until(`!!document.querySelector('.builds .plain')`)
  await p.js(`document.querySelector('.builds .plain').click()`)
  check('removing asks first', await p.until(`/can’t be undone/.test(document.querySelector('.confirm')?.textContent)`))
  await p.js(`document.querySelector('.confirm .danger').click()`); await sleep(500)
  check('the build is removed', (await list(p)).length === 2, (await list(p)).map((b: any) => b.name))
  if (process.env.SHOT) { await p.js(`location.reload()`); await sleep(1500); const s = await p.send('Page.captureScreenshot'); writeFileSync(process.env.SHOT, Buffer.from(s.result.data, 'base64')) }
  await app.stop()
}

const only = process.env.ONLY
const results = await Promise.allSettled([only !== 'main' && needsPerson(), only !== 'stuck' && everythingElse()])
for (const r of results) if (r.status === 'rejected') { failures++; console.log('ERROR', r.reason) }
console.log(failures ? `${failures} failed` : 'all passed')
server.closeAllConnections(); server.close()
await sleep(500)
try { rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch { /* Windows may still hold a file */ }
process.exit(failures ? 1 : 0)
