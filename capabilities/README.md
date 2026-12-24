# Capabilities

Each folder is one part that games share, such as a tool or a library. `npm run list` says when to use which.

## How a part arrives

1. **Two real uses.** A game, an experiment or another part builds on it. For a library with fewer, `provenBy` in `capability.json` names the one there is and the one that comes next. Everybody can read that file, so write "a game in a private repository", and never which one.
2. **One job, one folder.** `capability.json` says what for. `contract/` holds the formats, each with an example. `typescript/`, `three/` or a folder named after an engine holds a library, and `command/` holds programs for the shell.
3. **A small door.** `package.json` is named `@melodic-software/<part>`, or `@melodic-software/<part>-<piece>` for any piece but `typescript`. The `"exports"` of a library is `./index.ts`. Other parts are asked for by name, and never by the path of a file.
4. **Moved, not copied.** Bring its tests, take out what nobody uses, and let every old user import it from here.
5. **Words for people** stand in `words/en.json` of the piece. A page keeps only its `<title>` in the HTML. What may be changed is a setting with a good default.
6. **Shown at work.** Use it in a real page or game, and look. Then run `npm install`, `npm run generate` and `npm run check`.

Parts arrive side by side, each on its own branch. Only `package-lock.json` is touched by all of them: take the one from `main`, then run `npm install`.
