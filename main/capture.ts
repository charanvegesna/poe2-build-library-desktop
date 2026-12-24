export type CaptureResult =
  | { state: 'ok'; capture: { url: string; doc: Record<string, unknown> } }
  | { state: 'waiting' } | { state: 'stale' } | { state: 'none' }

/**
 * Runs inside the Mobalytics page, so it must not use anything outside its own body.
 * Reads the guide the page already loaded and returns only the guide's public fields.
 */
export function capturePage(): CaptureResult {
  const state = (window as any).__PRELOADED_STATE__
  if (!state?.poe2State) return document.readyState === 'complete' && !/just a moment/i.test(document.title) ? { state: 'none' } : { state: 'waiting' }

  // The loaded data belongs to the first page of the visit. After in-page navigation it is a different guide.
  const first = performance.getEntriesByType('navigation')[0]?.name
  if (first && new URL(first).pathname.replace(/\/$/, '') !== location.pathname.replace(/\/$/, '')) return { state: 'stale' }

  let found: any = null
  const visit = (v: any, depth: number) => {
    if (found || !v || typeof v !== 'object' || depth > 14) return
    if (v.id && Array.isArray(v.content) && v.data?.buildVariants) { found = v; return }
    for (const key in v) visit(v[key], depth + 1)
  }
  visit(state.poe2State, 0)
  if (!found) return { state: 'none' }

  const { id, version, createdAt, updatedAt, firstPublishedAt, content, data, tags, author } = found
  const doc = {
    id, version, createdAt, updatedAt, firstPublishedAt, data,
    content: content.filter((w: any) => !/Comments|PromoBanner|Discovery/.test(w.__typename)),
    tags: { data: (tags?.data ?? []).map((t: any) => ({ groupSlug: t.groupSlug, name: t.name, slug: t.slug, imageUrl: t.imageUrl })) },
    author: { name: author?.name, links: (author?.links ?? []).map((l: any) => ({ url: l.url, network: { id: l.network?.id } })) },
  }
  return { state: 'ok', capture: { url: location.origin + location.pathname, doc } }
}
