/** Adds the packaged app to the application launcher for the current user. No root access needed. */
import { copyFileSync, cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
// The unpacked app is installed rather than the AppImage, because tools such as AppImageLauncher
// move and rename AppImages, which would break the launcher entry.
const built = join(root, 'release/linux-unpacked')
if (!existsSync(built)) { console.error('Run "npm run package:linux" first.'); process.exit(1) }
const share = process.env.XDG_DATA_HOME || join(homedir(), '.local/share')
const dir = join(share, 'poe2-build-library'), app = join(dir, 'app'), target = join(app, 'poe2-build-library')
mkdirSync(join(share, 'applications'), { recursive: true })
// Copied beside the old version and then swapped in, so a failed copy never leaves a broken app.
for (const old of [`${app}.new`, `${app}.old`]) rmSync(old, { recursive: true, force: true })
cpSync(built, `${app}.new`, { recursive: true, verbatimSymlinks: true })
if (existsSync(app)) renameSync(app, `${app}.old`)
renameSync(`${app}.new`, app)
rmSync(`${app}.old`, { recursive: true, force: true })
copyFileSync(join(root, 'data/icon.png'), join(dir, 'icon.png'))
writeFileSync(join(share, 'applications/poe2-build-library.desktop'), `[Desktop Entry]
Type=Application
Name=PoE2 Build Library
Comment=Save and track Path of Exile 2 build guides
Exec="${target}"
Icon=${join(dir, 'icon.png')}
Categories=Game;
StartupWMClass=poe2-build-library
Terminal=false
`)
console.log(`Installed. Open "PoE2 Build Library" from your app launcher.\n  ${target}`)
