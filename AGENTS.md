# games

Shared game tools, experiments and games, for any engine. Everybody can read this repository, and copies stay out there for good.

- A game that may ever be sold never enters here, not even as a first try. Not sure counts as may be sold. See `docs/public-or-private.md`.
- Nobody there to ask? Start the game in a private repository beside this one. It can become public later, never the other way round.
- To start a game or an experiment, run `npm run new`. To run one, `npm start -- games/<name>`.
- What only one game needs stays in that game. Before you write something that sounds general, look at `npm run list`, and before you write a script, at `npm run toolbox`.
- Before you finish, run `npm run check`. When it refuses something, do what its `Fix:` line says. Never loosen a check to get through.
- `NOT CHECKED` is part of the result. Repeat those lines in your report, and look at what they name yourself.
- Automated browser runs (captures and tests) must run headless by default, use an isolated per-run temporary user-data directory (under `TMPDIR` or `.work/`, never a host browser profile), stub `Element.prototype.requestPointerLock` so automation cannot trap the host cursor, and clean up browser processes on exit.
- Before adding any third-party asset, verify the original maker's provenance (not just a repackager's license tag) and respect site `robots.txt` and automated-fetch rules; record it with `npm run record -- <file>`.
- Two branches that both changed `package-lock.json`: take the one from `main`, then run `npm install`.
- Report two verdicts apart: whether it works, and whether it looks good. Say what was adopted, what was written by hand and what is faked.
