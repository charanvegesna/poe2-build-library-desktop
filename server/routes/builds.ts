import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Store } from '../db.ts'
import { diffBuilds } from '../../shared/diff.ts'
import { GuideFormatError } from '../../shared/normalize.ts'
import { parseBuildUrl } from '../../shared/url.ts'

const Id = z.object({ id: z.coerce.number().int().positive() })
const Obj = z.record(z.string(), z.unknown())
/** Unlisted document fields are dropped, so nothing beyond the guide is ever stored. */
const CaptureBody = z.object({
  url: z.string(),
  doc: z.object({
    id: z.string().min(1), version: z.number().nullish(), createdAt: z.string().nullish(), updatedAt: z.string().nullish(),
    firstPublishedAt: z.string().nullish(), content: z.array(Obj), data: Obj, tags: Obj.nullish(),
    author: z.object({ name: z.string().nullish(), links: z.array(Obj).nullish() }).nullish(),
  }),
})
const Attribute = z.number().int().min(0).max(5000).nullable(), Percent = z.number().min(-500).max(500)
const ItemTexts = z.record(z.string().max(40), z.string().max(8000)).refine((r) => Object.keys(r).length <= 60)
const ProgressBody = z.object({
  stageId: z.string().max(200).nullable(), level: z.number().int().min(1).max(100).nullable(),
  done: z.array(z.string().max(300)).max(5000),
  gear: ItemTexts.optional(), act: z.number().int().min(1).max(7).optional(),
  attributes: z.object({ str: Attribute, dex: Attribute, int: Attribute }).optional(),
  resist: z.object({
    picks: z.record(z.string().max(40), z.enum(['mine', 'guide', 'try', 'none'])), tries: ItemTexts, passives: z.boolean(), set: z.enum(['set1', 'set2', 'set3']),
    extra: z.object({ fire: Percent, cold: Percent, lightning: Percent, chaos: Percent }),
  }).optional(),
})

export function buildRoutes(app: FastifyInstance, store: Store, nodeName: (id: string) => string) {
  app.get('/api/builds', () => store.list())

  app.get('/api/builds/lookup', (req, reply) => {
    const url = parseBuildUrl(z.object({ url: z.string() }).parse(req.query).url)
    if (!url) return reply.code(400).send({ error: 'That is not a Mobalytics PoE2 build link.' })
    return { id: store.idForUrl(url) }
  })

  app.post('/api/import', { bodyLimit: 12 * 1024 * 1024 }, (req, reply) => {
    const body = CaptureBody.safeParse(req.body)
    if (!body.success) {
      const where = body.error.issues[0]?.path.join('.') || 'document'
      return reply.code(422).send({ error: `Mobalytics' page format looks different than expected (at "${where}"). Your saved builds were not changed.` })
    }
    const url = parseBuildUrl(body.data.url)
    if (!url) return reply.code(400).send({ error: 'That is not a Mobalytics PoE2 build link.' })
    try { return store.import({ url, doc: body.data.doc }) } catch (e) {
      if (e instanceof GuideFormatError) return reply.code(422).send({ error: `${e.message} Your saved builds were not changed.` })
      throw e
    }
  })

  app.get('/api/builds/:id', (req, reply) => {
    const { id } = Id.parse(req.params)
    const snapshots = store.snapshots(id)
    const build = snapshots[0] && store.snapshot(id, snapshots[0].id)
    if (!build) return reply.code(404).send({ error: 'Build not found.' })
    return { summary: store.list().find((b) => b.id === id), build, snapshots, progress: store.progress(id), notes: store.notes(id) }
  })

  app.get('/api/builds/:id/diff', (req, reply) => {
    const { id } = Id.parse(req.params)
    const q = z.object({ from: z.coerce.number().int(), to: z.coerce.number().int() }).parse(req.query)
    const from = store.snapshot(id, q.from), to = store.snapshot(id, q.to)
    if (!from || !to) return reply.code(404).send({ error: 'Snapshot not found.' })
    return diffBuilds(from, to, nodeName)
  })

  app.post('/api/builds/:id/seen', (req) => { store.markSeen(Id.parse(req.params).id); return { ok: true } })

  app.delete('/api/builds/:id', (req, reply) =>
    store.remove(Id.parse(req.params).id) ? { ok: true } : reply.code(404).send({ error: 'Build not found.' }))

  app.put('/api/builds/:id/progress', (req, reply) => {
    const { id } = Id.parse(req.params)
    if (!store.exists(id)) return reply.code(404).send({ error: 'Build not found.' })
    store.saveProgress(id, ProgressBody.parse(req.body))
    return { ok: true }
  })
  app.put('/api/builds/:id/notes', (req, reply) => {
    const { id } = Id.parse(req.params)
    if (!store.exists(id)) return reply.code(404).send({ error: 'Build not found.' })
    store.saveNotes(id, z.object({ body: z.string().max(200_000) }).parse(req.body).body)
    return { ok: true }
  })
}
