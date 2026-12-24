import { contextBridge, ipcRenderer } from 'electron'
import type { Desktop } from '../shared/desktop.ts'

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
  toolbar: { act: (action) => ipcRenderer.send('toolbar', action), onState: on('browse-state') },
}
contextBridge.exposeInMainWorld('desktop', desktop)
