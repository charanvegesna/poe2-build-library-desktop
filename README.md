# PoE2 Build Library: desktop app

Save Mobalytics Path of Exile 2 guides on your own computer, split into skill tree, gems, leveling and gear. The app shows when a guide was updated and what changed, and it has PoE2 wiki search built in.

## Install

You need Node 24 or newer to build it.

**Linux**, in this folder:

```sh
npm install
npm run package:linux
npm run install:linux     # adds it to your app launcher, no root needed
```

**Windows:** run the "Windows installer" job under Actions on GitHub and download the result, or run `npm install` and `npm run package:windows` on a Windows PC. The installer is not signed, so Windows shows a warning the first time.

## Use

- **Import:** paste a link such as `mobalytics.gg/poe-2/builds/…`.
- **Browse guides** opens Mobalytics inside the app. Press **Save this build** (Ctrl+S) on a guide you like.
- **If Mobalytics shows a "Just a moment" check** for longer than 30 seconds, its window appears. Finish the check there and the import continues.
- **Updates:** choose **Check for update**, or visit a saved guide in the Browse guides window. Differences appear under **Changes**.
- **Outdated guides** are marked in your list and at the top of the build. The app compares the guide's patch and last edit with the game's release dates, which it reads from the PoE2 wiki.
- **Saved builds** are behind the menu button at the top left.
- **Equipment** is laid out like the game's inventory. Hover over an item for its details, click it for its wiki page, or use its corner icons to tick it off or find it on the trade site.
- **My gear** compares what you wear with your guide. Your items are saved with the build.
  - **Upgrades:** enter your level, click a slot and paste an item copied in the game with Ctrl+C, or build it by hand. You get the best bases and uniques you can wear now.
  - **Resistances:** pick your item, the guide's or one you are considering for each slot. The totals include the act penalty, ticked quest rewards, runes and the guide's passives.
  - **Stats to look for:** what the guide wants on each slot, with the best tier you can wear at your level.
- **Wiki:** use the search box, or click any underlined gem or item name.

## Your library

Everything is in `builds.db`, in `~/.config/poe2-build-library` on Linux and `%APPDATA%\poe2-build-library` on Windows. **File > Open library folder** takes you there (press Alt if the menu is hidden). Close the app before copying the file as a backup. Updating or uninstalling the app leaves it alone.

To start with the builds from the web app, before saving anything here: `npm run copy-library -- /path/to/builds.db`

## Good to know

- Changes can only be shown from your first import onward.
- "Path order" is the order passives are stored in the guide. It is always connected, but the author may suggest a different priority.
- Items can only be pasted from the English version of the game.
- The damage shown for a weapon is the weapon's own, not your character's.
- Atlas choices are stored as numbers only, so the app links to the original guide for their layout.
- The app opens no network port. Mobalytics pages run in their own sandboxed session and cannot reach your library.

## Development

| Command | What it does |
|---|---|
| `npm start` | Build and run from source, using your real library |
| `npm test` | Unit and server tests |
| `npm run test:app` | Runs the real app against a local stand-in for Mobalytics, with a temporary library. Needs `openssl`, opens windows and uses the clipboard |
| `npm run typecheck` | Type check |
| `npm run update-tree -- 1_0` | Download passive tree data for a game version |
| `python3 -I scripts/update-tree-art.py 1_0` | Download and pack the passive tree's pictures. Run it after `update-tree`. Needs Python 3.14 and Pillow |
| `npm run update-items` | Download bases, modifiers, uniques and runes. Run it after a game update |

`main/` is the desktop side: `library.ts` serves the pages and API at `app://library`, and `guide.ts` handles the Mobalytics windows. If Mobalytics changes its page format, look at `shared/normalize.ts` and `main/capture.ts`.

## Credits

Passive tree and item data, and the tree's pictures, come from [Path of Building Community (PoE2)](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2); its license is in `data/PathOfBuilding-LICENSE.md`. Wiki content comes from the [PoE2 Wiki](https://www.poe2wiki.net) under CC BY-NC-SA 3.0. Guides belong to their authors, so keep your copies personal. Not affiliated with Grinding Gear Games or Mobalytics.
