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
- Third-party assets must come from verified original makers with a clear redistributable license — never ripped or extracted from commercial games, never using placeholder provenance, and never fetched against a site's `robots.txt` or automated-fetch policy.
- Commits that were not pushed yet are looked at as well, because a push publishes every one of them.

No check can know whether a record is true, whether a text or a picture gives away something personal, or whether code outside `vendor/` was copied.

The checks run before each commit, in the hook that `npm run prepare` installs. On GitHub they run after the push, when the files are already public.

## Start a private game

1. Make a repository beside this one: `git init ../<name>`. Later, push it to an empty private repository on GitHub.
2. From here, run `npm run new -- games/<name> --engine <engine> --may-be-sold yes --root ../<name>`.
3. Check it in the same way: `npm run check -- --root ../<name>`. It has no commit hook and no checks on GitHub yet.

Never name the private game here: not in a file, a commit message or a pull request.

## Use a shared tool in it

A private game uses a shared tool as a package: a file attached to a release, asked for by its address. Its lock file keeps the fingerprint, so the game never gets another version by surprise. No command packs a tool yet, and nothing is released. Until then, run the tools from a copy of this repository beside the private one:

```sh
npm run toolbox -- <tool> --game ../<name>/games/<game>    # with the settings of that game
npm run toolbox -- mcp --help                              # how an agent starts the same tools
```

Paths start here, so a file of the game is `../<name>/...`. Leave out `--root`: with it, you get the tools that lie in the private repository, and none of these.
