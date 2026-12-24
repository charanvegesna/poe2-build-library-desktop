import { contextBridge, ipcRenderer } from 'electron'
import type { BrowseState, Desktop } from '../shared/desktop.ts'

const on = <T>(channel: string) => (listener: (value: T) => void) => {
  const handler = (_e: unknown, value: T) => listener(value)
  ipcRenderer.on(channel, handler)
  return () => { ipcRenderer.off(channel, handler) }
}
const desktop: Desktop = {
  importBuild: (url) => ipcRenderer.send('import', url),
  onImport: on('import-event'),
  onLibraryChange: on('library-changed'),
  browse: () => ipcRenderer.send('browse'),
  toolbar: {
    act: (action) => ipcRenderer.send('toolbar', action),
    // Asks for the current state once it is listening, because the page below may have finished loading before that.
    onState: (listener) => { const off = on<BrowseState>('browse-state')(listener); ipcRenderer.send('toolbar', 'ready'); return off },
  },
}
contextBridge.exposeInMainWorld('desktop', desktop)
