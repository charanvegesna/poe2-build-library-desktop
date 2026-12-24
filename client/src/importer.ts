import { useCallback, useEffect, useRef, useState } from 'react'
import type {} from '../../shared/desktop.ts'
import type { ImportResult } from '../../shared/types.ts'
import { parseBuildUrl } from '../../shared/url.ts'

export type ImportState =
  | { phase: 'idle' }
  | { phase: 'working'; url: string; text: string }
  | { phase: 'done'; url: string; result: ImportResult }
  | { phase: 'failed'; url: string; error: string }

const TEXT = {
  opening: 'Loading the guide from Mobalytics…',
  'needs-you': 'Mobalytics is asking for a check. Finish it in the window that just opened and the import will continue.',
  saving: 'Saving the build…',
}

export function useImporter(onDone: (r: ImportResult) => void) {
  const [state, setState] = useState<ImportState>({ phase: 'idle' })
  const done = useRef(onDone)
  done.current = onDone

  useEffect(() => window.desktop.onImport((e) => {
    if (e.type === 'progress') setState({ phase: 'working', url: e.url, text: TEXT[e.stage] })
    if (e.type === 'failed') setState({ phase: 'failed', url: e.url, error: e.error })
    if (e.type === 'done') { setState({ phase: 'done', url: e.url, result: e.result }); done.current(e.result) }
  }), [])

  const start = useCallback((input: string) => {
    const url = parseBuildUrl(input)
    if (!url) {
      return setState({ phase: 'failed', url: input, error: 'That is not a Mobalytics PoE2 build link. It should look like mobalytics.gg/poe-2/builds/…' })
    }
    setState({ phase: 'working', url, text: TEXT.opening })
    window.desktop.importBuild(url)
  }, [])
  const reset = useCallback(() => setState({ phase: 'idle' }), [])
  return { state, start, reset }
}
export type Importer = ReturnType<typeof useImporter>
