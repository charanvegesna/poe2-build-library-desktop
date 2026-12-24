import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'

const root = join(import.meta.dirname, '..')
rmSync(join(root, 'build'), { recursive: true, force: true })
await build({
  entryPoints: { main: join(root, 'main/index.ts'), preload: join(root, 'main/preload.ts') },
  outdir: join(root, 'build'), outExtension: { '.js': '.cjs' },
  bundle: true, platform: 'node', format: 'cjs', target: 'node24', external: ['electron'], logLevel: 'warning',
})
