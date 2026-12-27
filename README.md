# games

Shared game tools, experiments, and games that are free for everybody to see. Any engine or none, 2D or 3D, with their pictures, sounds and models.

```sh
npm ci            # installs the packages
npm run prepare   # installs the commit hook, which looks at files before they can leave this computer
npm run engines   # fetches the engines that can be fetched, into .work/
npx playwright-core install chromium    # the browser that shared tools are tested with
npm run check     # looks at every file, checks types, tests the tools, opens every project it can
```

What it cannot do is printed as `NOT CHECKED`. Nobody has opened the Unity and Unreal starters yet.

| Folder | Holds |
| --- | --- |
| `games/`, `experiments/` | What is played. Each one stands alone, and none needs another |
| `libraries/` | What games and tools build on, such as controls, sliders for values, or a small web server |
| `tools/` | What people and agents start: they look at pages, make pictures or show choices. `tools/command-runner/` starts them |
| `tools/repository-checks/` | What looks at this repository, and the starters for new games |
| `docs/` | What may be public here |

A library or a tool is one package. Its folders say where the code runs: `core/` anywhere, `browser/` in a page, `node/` on a computer, `commands/` from a shell. `schemas/` holds its file formats.

| You want to | Do this |
| --- | --- |
| See every game, experiment and shared tool | `npm run list` |
| Find a tool for a job, or run one | `npm run toolbox` |
| Bring in a part that games share | Read [how a part arrives](libraries/README.md#how-a-part-arrives) |
| Make a tool, or connect two | Read [how tools fit together](tools/command-runner/README.md) |
| Play or change a game | `npm start -- games/<name>` |
| Start a game or an experiment | `npm run new` |
| Add a picture, sound, model or font | Put it in the game, then `npm run record -- <file>` |
| Add code that somebody else wrote | Put it in `vendor/`, or where the engine keeps add-ons, with its license |
| Make a game you may sell one day | Read [public or private](docs/public-or-private.md) first |
| Teach the checks a new engine | Copy a folder in `tools/repository-checks/engines/`, change it, then `npm run generate` |
| End an experiment | Add `ending` to its `experiment.json`. [Its schema](experiments/experiment.schema.json) lists the four ways |

No license is chosen yet, so nobody else may use what is here.
