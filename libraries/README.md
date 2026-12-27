# Libraries

Each folder is one part that games and tools build on. What people and agents start lies in `tools/`, and the same rules hold there. `npm run list` says when to use which.

## How a part arrives

1. **It knows no game.** One use is enough, and so is none yet, when you can say which other game would take it. What a single game wants is handed in from there: words, colors, numbers, rules, a piece of its own. `provenBy` in `module.json` may say who uses it outside of here. Everybody can read that file, so write "a game in a private repository", and never which one.
2. **One job, one folder.** `module.json` says what for. `schemas/` holds the formats, each with an example. `core/` runs everywhere, `browser/` in a page, `node/` on a computer, `threejs/` with that library, and `commands/` holds programs for the shell. What fits only one engine lies in a folder named after it.
3. **A small door.** `package.json` lies beside the folders and is named `@melodic-software/<part>`. The first door in the `"exports"` of a library is the `index.ts` of `core/`, `browser/` or `node/`. Other parts are asked for by name, and never by the path of a file.
4. **Moved, not copied.** Bring its tests, take out what nobody uses, and let every old user import it from here.
5. **Words for people** stand in a file of their own beside the page, such as `browser/<part>.en.json`. A page keeps only its `<title>` in the HTML. What may be changed is a setting with a good default.
6. **Shown at work.** Use it in a real page or game, and look. Then run `npm install`, `npm run generate` and `npm run check`.

Parts arrive side by side, each on its own branch. Only `package-lock.json` is touched by all of them: take the one from `main`, then run `npm install`.
