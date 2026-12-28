# games

Shared game tools, experiments and games, for any engine. Everybody can read this repository, and copies stay out there for good.

- `games/` and `experiments/` hold what is played, `libraries/` what games and tools build on, and `tools/` what people and agents start. The checks and the starters for new games lie in `tools/repository-checks/`.
- A game that may ever be sold never enters here, not even as a first try. Not sure counts as may be sold. If an experiment here turns out to be worth selling, start a private repository that day; the experiment stays public.
- Nobody there to ask? Start the game in a private repository beside this one. It can become public later, never the other way round.
- Never name a private game here: not in a file (in `provenBy`, write "a game in a private repository"), a commit message, a branch name, or a pull request.
- Manual guardrails no check enforces: no check reads pull request text or git tags, verifies honesty of a license record or `"mayBeSold"`, detects personal info in text or pictures, catches private-word nicknames, typos or binary media, or spots copied code outside `vendor/`.
- To start a game or an experiment, run `npm run new`. To run one, `npm start -- games/<name>`.
- Before you write something, look at `npm run list`, and before you write a script, at `npm run toolbox`.
- Design each thing as a small block that any game could take, also when only one game wants it now: one job, nothing about a game inside, and what differs is handed in, such as words, colors, numbers and rules. What is special about a game plugs in from that game. If there is no time to build it so, still cut it so, and say what is missing.
- An agent can use each block without a screen: a command starts it, and its state can be read as text.
- Before you finish, run `npm run check`. Repeat any `NOT CHECKED` lines in your report, and check what they name yourself.
- For automated browser runs, use `libraries/browser-launcher` (headless, temp profile, pointer-lock stub, clean-up on exit).
- Third-party assets must come from verified original makers (not just a repackager's license tag) with a clear redistributable license — never ripped or extracted from commercial games, never using placeholder provenance, and never fetched against a site's `robots.txt` or automated-fetch rules. For generated pictures, read the maker's terms in `round.json` first, and inspect generated SVGs before putting them in a page. Record every asset with `npm run record -- <file>`.
- Tool safety: never put a tunnel or proxy in front of `libraries/local-web-server` or expose private data in `openToAll`; open only `choose-look` rounds you trust and check that `look-round` is on `127.0.0.1` or `localhost` before importing it; check images before passing them as `--references` to picture makers (they are sent to the provider), and switch off subscription auto-overage in provider accounts if you want no extra charges.
- Two branches that both changed `package-lock.json`: take the one from `main`, then run `npm install`.
- Report two verdicts apart: whether it works, and whether it looks good. Say what was adopted, what was written by hand and what is faked.
