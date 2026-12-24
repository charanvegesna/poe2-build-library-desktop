import { useEffect, useMemo, useState } from 'react'
import { fromGuide, indexItems, none, parseItem, type ItemIndex, type ParsedItem } from '../../shared/items.ts'
import type { Progress, ResistSetup } from '../../shared/types.ts'
import { api } from './api.ts'
import { useBuild } from './ctx.tsx'

let index: ItemIndex | null = null
let loading: Promise<ItemIndex> | null = null
/** Item data is about 1 MB, so it is only fetched by the screens that use it. */
export function useItems(): ItemIndex | null {
  const [ix, set] = useState(index)
  useEffect(() => {
    if (index) return
    let on = true
    loading ??= api.items().then((d) => (index = indexItems(d)))
    loading.then((i) => { if (on) set(i) }, () => { loading = null })
    return () => { on = false }
  }, [])
  return ix
}
const read = (text: string | undefined, ix: ItemIndex | null): ParsedItem | null => {
  if (!text || !ix) return null
  try { return parseItem(text, ix) } catch { return null }
}
export type Worn = Record<string, ParsedItem>
const readAll = (texts: Record<string, string> | undefined, ix: ItemIndex | null): Worn =>
  Object.fromEntries(Object.entries(texts ?? {}).flatMap(([slot, t]) => { const p = read(t, ix); return p ? [[slot, p]] : [] }))

export const EMPTY_SETUP: ResistSetup = { picks: {}, tries: {}, passives: true, set: 'set1', extra: none() }
export function useMyGear() {
  const { progress, stage } = useBuild()
  const ix = useItems()
  const setup = progress.resist ?? EMPTY_SETUP
  const mine = useMemo(() => readAll(progress.gear, ix), [progress.gear, ix])
  const tries = useMemo(() => readAll(setup.tries, ix), [setup.tries, ix])
  const guide = useMemo((): Worn => (ix ? Object.fromEntries(stage.gear.map((g) => [g.slot, fromGuide(g.item, ix)])) : {}), [stage, ix])
  return { ix, mine, tries, guide, setup }
}
export const without = (texts: Record<string, string> | undefined, slot: string): NonNullable<Progress['gear']> => Object.fromEntries(Object.entries(texts ?? {}).filter(([k]) => k !== slot))
