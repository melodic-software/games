# Public or private

Everybody can read this repository, download it and keep it. Making it private later calls nothing back.

| It is | It lives |
| --- | --- |
| A tool that games share | Here |
| An experiment, or a game you are happy to give away | Here |
| A game that may be sold, or you are not sure | In its own private repository, from its first day |

If an experiment here turns out to be worth selling, start a private repository that day. The experiment itself stays public.

## What the checks hold

- Every game here must say `"mayBeSold": false`. No setting switches this off. No check can know whether the answer is honest.
- Store kits, console kits, engine source, signing keys, bought assets and archives are refused by name, and some by the words inside.
- Every picture, sound, model and font needs a record beside it: who made it, from what, and what may be done with it. Only licenses that let everybody pass the file on are allowed. Code from somebody else needs its license too, if it lies in `vendor/` or where the engine keeps add-ons.
- A record is refused if it holds a placeholder, such as `unknown`, or says that the file was ripped or extracted from a commercial game.
- Names that must stay private, such as a game nobody knows yet, are refused in files, in the names of files and branches, and in the messages of commits. The list of them never enters here. Write one name in each line of a file outside this repository, and tell this copy where it is: `git config games.privateWords ~/.config/games/private-words.txt`. Without a list, the check says so. A report gives the line of the list and never the name.
- Such a name is found in small letters and capitals, as one word or with a space, a line break, `-`, `_`, `.`, `+` or `%20` between its words, and with an `s` or a number behind it. A nickname, another ending, a spelling mistake, and what a picture, a sound or a packed file says are not found. Give those that matter a line of their own.
- Commits that were not pushed yet are looked at as well, because a push publishes every one of them, with every name a file ever had. Before a push, the hook looks at the branches that Git is about to send, whichever one is checked out.

No check reads the text of a pull request or of a tag, and none can know whether a record is true, whether a text or a picture gives away something personal, or whether code outside `vendor/` was copied. Before you add a file from somebody else, make sure yourself that it comes from its original maker, and that the site's `robots.txt` and rules allowed the way it was fetched.

The checks run before each commit and each push, in the hooks that `npm run prepare` installs. On GitHub they run after the push, when the files are already public.

## Start a private game

1. Make a repository beside this one: `git init ../<name>`. Later, push it to an empty private repository on GitHub.
2. From here, run `npm run new -- games/<name> --engine <engine> --may-be-sold yes --root ../<name>`.
3. Check it in the same way: `npm run check -- --root ../<name>`. It has no commit hook and no checks on GitHub yet.

Never name the private game here: not in a file, a commit message or a pull request.

## Use a shared part in it

The private repository lies beside a copy of this one, and the game links the parts it needs. In the private repository:

```sh
npm install ../games/capabilities/<part>/typescript --workspace games/<game>
```

The game then imports `@melodic-software/<part>`, with its types. Nothing is built, packed or published. If this copy was never installed, run `npm ci` in it first, because a part finds its own packages here.

- **The game gets the part as it lies in that copy.** A `git pull` here changes the game too. To stay at one version, give the game a copy of its own and link to that: `git worktree add ../games-for-<game> <commit>`.
- **Whoever clones the private repository** needs a copy of this one in the same place beside it.
- **Only the door can be imported,** which is what `index.ts` offers. If something is missing there, add it here, in the open, and never copy the part.
- **A game in the browser** needs the `vite.config.ts` below. Without `allow`, `npm start` shows no picture and plays no sound that a part brings along, because they lie outside the private repository. Without `dedupe`, the built game holds three.js twice, and the two do not know each other's objects.

```ts
import { defineConfig, searchForWorkspaceRoot } from "vite";

export default defineConfig({
  resolve: { dedupe: ["three"] },
  server: { fs: { allow: [searchForWorkspaceRoot(process.cwd()), "../../../games"] } },
});
```

Commands are not linked. They run from here, with the settings of the game:

```sh
npm run toolbox -- <tool> --game ../<name>/games/<game>
npm run toolbox -- mcp --help                              # how an agent starts the same tools
```

Paths start here, so a file of the game is `../<name>/...`. Leave out `--root`: with it, you get the tools that lie in the private repository, and none of these.
