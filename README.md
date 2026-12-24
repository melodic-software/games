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

| You want to | Do this |
| --- | --- |
| See every game, experiment and shared tool | `npm run list` |
| Find a tool for a job, or run one | `npm run toolbox` |
| Bring in a part that games share | Read [how a part arrives](capabilities/README.md#how-a-part-arrives) |
| Make a tool, or connect two | Read [how tools fit together](capabilities/toolbox/command/README.md) |
| Play or change a game | `npm start -- games/<name>` |
| Start a game or an experiment | `npm run new` |
| Add a picture, sound, model or font | Put it in the game, then `npm run record -- <file>` |
| Add code that somebody else wrote | Put it in `vendor/`, or where the engine keeps add-ons, with its license |
| Make a game you may sell one day | Read [public or private](docs/public-or-private.md) first |
| Teach the checks a new engine | Copy a folder in `architecture/engines/`, change it, then `npm run generate` |
| End an experiment | Add `ending` to its `experiment.json`. [Its schema](experiments/experiment.schema.json) lists the four ways |

No license is chosen yet, so nobody else may use what is here.
