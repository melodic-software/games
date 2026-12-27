# games

Shared game tools, experiments and games, for any engine. Everybody can read this repository, and copies stay out there for good.

- `games/` and `experiments/` hold what is played, `libraries/` what games and tools build on, and `tools/` what people and agents start. The checks and the starters for new games lie in `tools/repository-checks/`.
- A game that may ever be sold never enters here, not even as a first try. Not sure counts as may be sold. See `docs/public-or-private.md`.
- Nobody there to ask? Start the game in a private repository beside this one. It can become public later, never the other way round.
- To start a game or an experiment, run `npm run new`. To run one, `npm start -- games/<name>`.
- Before you write something, look at `npm run list`, and before you write a script, at `npm run toolbox`.
- Design each thing as a small block that any game could take, also when only one game wants it now: one job, nothing about a game inside, and what differs is handed in, such as words, colors, numbers and rules. What is special about a game plugs in from that game. If there is no time to build it so, still cut it so, and say what is missing.
- An agent can use each block without a screen: a command starts it, and its state can be read as text.
- Before you finish, run `npm run check`. Repeat any `NOT CHECKED` lines in your report, and check what they name yourself.
- For automated browser runs, use `tools/repository-checks/checks/browser-isolation.ts` (headless, temp profile, pointer-lock stub) and clean up browser processes on exit.
- Before adding any third-party asset, verify the original maker's provenance (not just a repackager's license tag) and respect site `robots.txt` and automated-fetch rules; record it with `npm run record -- <file>`.
- Two branches that both changed `package-lock.json`: take the one from `main`, then run `npm install`.
- Report two verdicts apart: whether it works, and whether it looks good. Say what was adopted, what was written by hand and what is faked.
