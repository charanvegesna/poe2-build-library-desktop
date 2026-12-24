import { protocol } from 'electron'
import type { Capture } from '../shared/normalize.ts'
import type { ImportResult } from '../shared/types.ts'
import { createApp, HOST, ORIGIN, type AppOptions } from '../server/app.ts'
import type { Store } from '../server/db.ts'

/** Must run before the app is ready. */
export const registerScheme = () =>
  protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

/** Serves the pages and the API at app://library without opening a port. */
export function openLibrary(store: Store, options: AppOptions) {
  const app = createApp(store, options)

  protocol.handle('app', async (request) => {
    const url = new URL(request.url)
    if (url.host !== HOST) return new Response('Not found', { status: 404 })
    // Electron leaves the Origin header out here. That is fine: app:// is only registered in the default session,
    // which only ever shows the app's own pages. Mobalytics runs in a separate session where app:// does not exist.
    const from = request.headers.get('origin') ?? originOf(request.referrer) ?? ORIGIN
    if (from !== ORIGIN) return new Response('Forbidden', { status: 403 })
    const body = request.body ? Buffer.from(await request.arrayBuffer()) : undefined
    const type = request.headers.get('content-type')
    const res = await app.inject({
      method: request.method as 'GET', url: url.pathname + url.search, payload: body,
      headers: { host: HOST, origin: from, ...(type ? { 'content-type': type } : {}) },
    })
    const headers = new Headers()
    for (const [k, v] of Object.entries(res.headers)) if (v !== undefined && k !== 'connection' && k !== 'transfer-encoding') headers.set(k, String(v))
    const empty = res.statusCode === 204 || res.statusCode === 304
    return new Response(empty ? null : new Uint8Array(res.rawPayload), { status: res.statusCode, headers })
  })

  return {
    idForUrl: (url: string) => store.idForUrl(url),
    /** Goes through the same route, and so the same checks, as every other request. */
    async save(capture: Capture): Promise<ImportResult> {
      const res = await app.inject({ method: 'POST', url: '/api/import', headers: { host: HOST, origin: ORIGIN }, payload: capture })
      const body = res.json()
      if (res.statusCode !== 200) throw new Error(body.error ?? 'The build could not be saved.')
      return body
    },
    close: () => app.close(),
  }
}
export type Library = ReturnType<typeof openLibrary>

function originOf(referrer: string): string | null {
  try { const u = new URL(referrer); return `${u.protocol}//${u.host}` } catch { return null }
}
