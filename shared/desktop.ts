import type { ImportResult } from './types.ts'

/** What the app's pages may ask of the desktop side. Exposed as `window.desktop` by main/preload.ts. */
export type ImportEvent =
  | { type: 'progress'; url: string; stage: 'opening' | 'needs-you' | 'saving' }
  | { type: 'done'; url: string; result: ImportResult }
  | { type: 'failed'; url: string; error: string }
export interface BrowseState {
  url: string; canBack: boolean; canForward: boolean; loading: boolean; isBuild: boolean; saving: boolean
  message: { text: string; kind: 'good' | 'bad' } | null
}
export interface Desktop {
  importBuild(url: string): void
  onImport(listener: (e: ImportEvent) => void): () => void
  /** Fires when a build was saved outside the import form. The id is set when it should be opened. */
  onLibraryChange(listener: (openId: number | null) => void): () => void
  browse(): void
  toolbar: {
    act(action: 'back' | 'forward' | 'reload' | 'save'): void
    onState(listener: (s: BrowseState) => void): () => void
  }
}
declare global { interface Window { desktop: Desktop } }
