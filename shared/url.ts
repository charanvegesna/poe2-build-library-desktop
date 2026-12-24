const SLUG = '[A-Za-z0-9._~%-]+'
const PATH = new RegExp(`^/poe-2/(?:builds/${SLUG}|profile/${SLUG}/builds/${SLUG})/?$`)

/** Returns the canonical build URL (no query or fragment), or null if this is not a Mobalytics PoE2 build. */
export function parseBuildUrl(input: string): string | null {
  let text = input.trim()
  if (/^(www\.)?mobalytics\.gg\//i.test(text)) text = `https://${text}`
  let url: URL
  try { url = new URL(text) } catch { return null }
  if (url.protocol !== 'https:' || url.port || url.username) return null
  if (url.hostname !== 'mobalytics.gg' && url.hostname !== 'www.mobalytics.gg') return null
  if (!PATH.test(url.pathname)) return null
  return `https://mobalytics.gg${url.pathname.replace(/\/$/, '')}`
}

/** Only http(s) links are ever rendered. Relative links point at Mobalytics. */
export function safeUrl(input: unknown): string | null {
  if (typeof input !== 'string' || !input) return null
  try {
    const url = new URL(input, 'https://mobalytics.gg')
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch { return null }
}
