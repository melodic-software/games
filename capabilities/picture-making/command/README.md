# How pictures are made and ranked

Write down once what you want, ask every picture maker on this computer for it, and let a person rank the answers without knowing who made which. A brief is a small file:

```json
{
  "format": "picture-brief",
  "version": 1,
  "name": "paper-lantern",
  "kind": "object",
  "shape": "3:2",
  "words": "A paper lantern on a wooden post at dusk, seen from the side. No text."
}
```

```sh
npm run toolbox -- make-pictures --brief lantern.json --folder .work/rounds
npm run toolbox -- rank-pictures --rounds .work/rounds/paper-lantern-1/round.json --rankings .work/rankings
npm run toolbox -- count-rankings --rankings .work/rankings/paper-lantern-1.owner.json
```

The pictures of one brief are a round, and a round has at most nine, one for each number key. `rank-pictures` opens a page for one or many rounds: a number key for each picture, the best first. Every key is saved at once, so the page can be closed and opened again. It says who made what only when every round is answered. `count-rankings` adds up the rankings of many days.

- **After other pictures:** `--references sky.png --references shadows.png`. Let the words say what to take from picture 1 and from picture 2. It also takes a place in a file, so the best picture of a ranking is `--references .work/rankings/paper-lantern-1.owner.json#/ranked/0/file`, and the second best ends in `#/ranked/1/file`. With both, you get one picture made from two. If one of them cannot be read as a picture, nobody is asked.
- **Look at a picture before you give it away.** A reference goes to the company behind each maker.
- **Another try** is the same command again. It makes a new round, and never touches an old one.

## The makers

| Maker | Its program | What it gives |
| --- | --- | --- |
| `codex` | [Codex](https://github.com/openai/codex), signed in with ChatGPT | A painted picture |
| `antigravity` | [Antigravity](https://antigravity.google), signed in with Google | A painted picture |
| `claude-drawing` | [Claude Code](https://code.claude.com), signed in with a Claude subscription | A drawing in code, as a picture and as an SVG that you can change. Needs the browser of [capture](../../capture/command/README.md) |

**One of them is enough.** A maker whose program is missing is passed over, and the round says so. With a single maker, ask it several times, or there is nothing to choose from: `--pictures-each 3`. For more, name it, because three makers with three each already fill a round: `--makers codex --pictures-each 6`. To keep that, or to choose who is asked, write it into the [settings](../../toolbox/command/README.md).

**A picture uses up a part of your subscription, and must never send a bill.** Every maker first checks how its program is signed in, and refuses if that costs money. Antigravity must also report something left for each of its limits, and a missing number counts as nothing, because it may leave out a 0. No API key reaches a program. One thing cannot be seen from here: an account that buys more by itself when the subscription is used up. If you do not want that, switch it off in the account.

**An SVG is code.** `make-pictures` looks at it as an image, where it can run no script and load nothing. Opened by itself in a browser, it could, so look into the file before you put it into a page.

To add a maker, add one file to [`makers/`](makers/). [`maker.ts`](maker.ts) says what it exports. Nothing else has to change: `--makers` takes the name of the file.

## Before a picture goes into a game

`round.json` says for each picture which program made it and what the terms of its maker say. Read those terms, then write the record that everybody can see: `npm run record -- <file>`.

## How the page works

- **Nothing on it tells who made a picture.** Order and addresses are dealt at random each time the page opens. It gets the shape of a picture but not the size, because that alone gives some makers away.
- **It never makes a person wait.** The next three sets lie painted under the one on top. A key that comes before a set can be seen waits for it, and none is dropped.
- **A late key belongs to the set before.** The last picture falls into place by itself, but many people press its number anyway. Within 0.6 seconds, that number or X still means the set that has just gone. The time is our own guess.
- **Pictures are as large as the window allows,** in one row if possible, since that is quicker to compare. Several rows have to show them clearly larger. The ground is a pure gray, so that it tints no picture, and light enough to show where a dark one ends.
- **Keys are heard before the screen gets them,** because [screen-parts](../../screen-parts/typescript/README.md) keeps keys away from the page around it.
- **Only the page that was opened last can save.** One that was forgotten in another tab says so.

## What a ranking says

- **It is a first reaction**, not a judgment with reasons. The last picture of a round falls into place by itself, so last does not mean good.
- **A lead can be luck.** The page deals the first places at random 5000 times, and says how often a lead as large as the real one comes out.
- **A round where one maker made everything** is no contest. The page names no winner, and its pictures get no places in the count.
