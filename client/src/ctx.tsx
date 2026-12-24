import { createContext, useContext } from 'react'
import type { BuildSummary, Progress, Stage } from '../../shared/types.ts'
import type { Tree } from '../../shared/tree.ts'
import type { BuildDetail } from './api.ts'

export interface Ctx {
  detail: BuildDetail
  builds: BuildSummary[]
  stage: Stage
  previous: Stage | null
  setStage: (id: string) => void
  tree: Tree | null
  progress: Progress
  update: (p: Partial<Progress>) => void
  toggle: (key: string) => void
  openWiki: (title: string) => void
  go: (section: string) => void
  refresh: () => void
}
export const BuildContext = createContext<Ctx | null>(null)
export const useBuild = () => useContext(BuildContext)!
/** Opens the wiki panel. Also available where no build is loaded. */
export const WikiContext = createContext<(title: string) => void>(() => {})
export const useWiki = () => useContext(WikiContext)
