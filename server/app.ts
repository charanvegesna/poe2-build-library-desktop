import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import Fastify from 'fastify'
import fastifyStatic from '@fastify/static'
import { ZodError } from 'zod'
import { buildTree, type RawTree } from '../shared/tree.ts'
import type { Store } from './db.ts'
import { buildRoutes } from './routes/builds.ts'
import { wikiRoutes } from './routes/wiki.ts'

/** The app's private address. It only exists inside the app's own windows; nothing listens on the network. */
export const HOST = 'library'
export const ORIGIN = `app://${HOST}`

export interface AppOptions { dataDir: string; clientDir?: string; fetcher?: typeof fetch; onError?: (e: unknown) => void }

export function createApp(store: Store, options: AppOptions) {
  const app = Fastify({ logger: false })
  const tree = buildTree(JSON.parse(readFileSync(join(options.dataDir, 'tree.json'), 'utf8')) as RawTree)
  const treeJson = JSON.stringify(tree), itemsJson = readFileSync(join(options.dataDir, 'items.json'), 'utf8')
  const names = new Map(tree.nodes.map((n) => [n.id, n.name]))
  const nodeName = (id: string) => names.get(id) ?? tree.options[id]?.name ?? `Unknown node ${id}`

  // A second line of defence: requests are only ever passed in by main/library.ts.
  app.addHook('onRequest', async (req, reply) => {
    const { host, origin } = req.headers
    if (host !== HOST) return reply.code(403).send({ error: 'Unknown host.' })
    if (origin && origin !== ORIGIN) return reply.code(403).send({ error: 'This site may not use the app.' })
    if (!origin && !['GET', 'HEAD'].includes(req.method)) return reply.code(403).send({ error: 'Missing origin.' })
  })
  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-content-type-options', 'nosniff').header('referrer-policy', 'no-referrer')
    reply.header('content-security-policy',
      "default-src 'self'; img-src 'self' https://cdn.mobalytics.gg data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
  })
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: 'The request was not valid.' })
    const status = (err as { statusCode?: number }).statusCode ?? 500
    if (status >= 500) options.onError?.(err)
    return reply.code(status).send({ error: status >= 500 ? 'Something went wrong inside the app.' : (err as Error).message })
  })

  app.get('/api/tree', (_req, reply) => reply.type('application/json').header('cache-control', 'no-cache').send(treeJson))
  app.get('/api/items', (_req, reply) => reply.type('application/json').header('cache-control', 'no-cache').send(itemsJson))
  buildRoutes(app, store, nodeName)
  wikiRoutes(app, store, options.fetcher)

  if (options.clientDir) app.register(fastifyStatic, { root: options.clientDir })
  return app
}
