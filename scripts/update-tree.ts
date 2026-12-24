/** Downloads passive tree data from Path of Building (PoE2). Usage: npm run update-tree [-- 1_0] */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildTree } from '../shared/tree.ts'

const version = process.argv[2] ?? '1_0'
if (!/^\d+_\d+$/.test(version)) throw new Error('Version should look like 1_0')
const base = 'https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev'
const get = async (path: string) => {
  const res = await fetch(`${base}/${path}`)
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
  return res.text()
}
const [tree, license] = await Promise.all([get(`src/TreeData/${version}/tree.json`), get('LICENSE.md')])
const { nodes } = buildTree(JSON.parse(tree)) // refuse to save data the app cannot read
if (nodes.length < 1000) throw new Error('The downloaded tree looks incomplete.')
const data = join(import.meta.dirname, '../data')
writeFileSync(join(data, 'tree.json'), tree)
writeFileSync(join(data, 'PathOfBuilding-LICENSE.md'), license)
console.log(`Saved ${nodes.length} nodes (tree ${version}).`)
