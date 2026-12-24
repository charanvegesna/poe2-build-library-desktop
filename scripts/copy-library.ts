/**
 * Copies an existing builds.db into the desktop app, once.
 * Usage: npm run copy-library -- /path/to/builds.db
 */
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'

const from = process.argv[2] && resolve(process.argv[2])
if (!from || !existsSync(from)) { console.error('Give the path of the builds.db file to copy.'); process.exit(1) }
const data = process.platform === 'win32' ? process.env.APPDATA! : process.platform === 'darwin' ? join(homedir(), 'Library/Application Support') : process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
const dir = join(data, 'poe2-build-library'), to = join(dir, 'builds.db')
if (existsSync(to)) { console.error(`The desktop app already has a library, so nothing was copied:\n  ${to}`); process.exit(1) }

mkdirSync(dir, { recursive: true })
const part = `${to}.part`
rmSync(part, { force: true })
const source = new DatabaseSync(from, { readOnly: true })
await backup(source, part) // safe while another app has the file open
source.close()
const copy = new DatabaseSync(part)
copy.exec('PRAGMA journal_mode = DELETE') // keeps everything in the one file that gets renamed
const n = (copy.prepare('SELECT COUNT(*) AS n FROM builds').get() as { n: number }).n
copy.close()
renameSync(part, to)
console.log(`Copied ${n} saved ${n === 1 ? 'build' : 'builds'} to ${to}`)
