# How to ask for a look

A round is one file with questions, options and their pictures. The page shows them large, runs the game in their place, and writes down every answer at once.

```sh
npm run toolbox -- choose-look --round <round.json> --practice   # look at it yourself first
npm run toolbox -- choose-look --round <round.json>              # then for the person
```

It works until Ctrl+C. While it does, standard output has one line for each thing that was said, so read it as it comes. With `--json` each line is a `news/1`: its `name` is `look.answered`, `look.finished` or `look.closed`, and its `data` is described in `./schemas/design-round-event.schema.json`.

`npm run example --workspace tools/design-options` opens a small round about a frog, in practice. It takes the pictures from the game first.

## Write a round

The format is `./schemas/design-round.schema.json`, with an example beside it. Paths are written from the folder of the file.

| You want | Write |
| --- | --- |
| One thing to change per question | One entry in `questions`, as many as you need. The person may answer in any order and come back. |
| A question that explains itself | `question` is the title, `asks` stands above Yes, Almost and No, `moment` says where to look, and `whilePlaying` what a player must know. Write no names from the code there: the person reads them. |
| What the person does here | `purpose`: one line under the title. Say that each option gets its own Yes, Almost or No, and that several can get a Yes. |
| Something that must be known before | `before`: a few short lines on the first page. Say there what is only a drawing. What can wait goes to `more`, which opens on a click. |
| How it is today | One option with `isToday`. Nobody is asked about it, and one key shows it in the place of another. Name it "Without this change": "today" could also mean the game with the new option. |
| Pictures, films, sounds | `shows`. Up to three are seen at once. The first also stands for the option in small places, so put the most telling one first. |
| The same options at two or three moments | `moments` in the question, and `moment` at each show. `aboutAt` has the words for a moment that shows something else. |
| Only a part of each picture to be judged | `crop` for the round or for one show. |
| Notes for whoever builds it | `notes`, anywhere they are allowed. The page never shows them. |

What a person would keep is asked for every option: in words, and at any spot with "Keep this". Take both into the next round, also from an option that got a No.

Files that are missing, names given twice and moments that do not exist are named before the page opens.

## Let the game answer

Leave out `game`, and the round is pictures only. With it, `serve` is the command that starts the game. `{port}` becomes a free port, in the command and in the address. The command runs in a shell, so open only rounds that you trust. Older rounds say `start`, with the program and its words one by one. They open as before.

Give every option a `variant`. It can be any JSON, and only the game reads it. The page adds `look-round=<address>` to the address of the game. At that address is the file that does the talking:

```ts
const answering = new URLSearchParams(location.search).get("look-round");
if (answering && ["127.0.0.1", "localhost"].includes(new URL(answering).hostname)) {
  const { answerLookRound } = await import(answering);
  const talk = answerLookRound({ begin, change, press, rest });
  talk.ready();
}
```

Keep the check of the address. Without it, a link could make a game that is online load any file. Vite says that it cannot analyze this import, and that does no harm. `browser/in-game.ts` says what each part does, and `node/examples/frog-hop/main.ts` is a whole game that answers.

A game in another engine can answer without that file. The messages are in `./schemas/design-round-message.schema.json`, with one example for each. In a web export, send them to the parent window with `postMessage`, and compare the origin of each message with the address in `look-round`, as [MDN says](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage).

| The game | So that |
| --- | --- |
| says `ready` only when everything is loaded, also what later variants need | playing begins at once |
| makes no sound and draws nothing after `rest`, also when it was still beginning | nobody hears a game that is not seen |
| changes the variant without starting again | two looks can be compared at the same place |
| **must** call `escape(true)` whenever Esc would close something of its own, such as a menu, and `escape(false)` when nothing is open. After `rest` nothing counts as open, so call it again when playing begins | Esc closes that first. Without the call, Esc leads the person out of the game, and the thing is still open when they come back |
| keeps at `rest` what the person had set | playing the same option again goes on where they were |
| loads the file before it listens to keys | numbers and Esc reach the page. Numbers typed into a field stay there |
| begins at the `moment` it is given | playing goes on from the picture that was looked at |

The game must allow to be shown in a frame. One that [local-server](../../libraries/local-web-server/README.md) serves does not.

## Why the page is built like this

**No standing still.** A game that prepares its shaders all at once can stop the whole browser for seconds, the page beside it too. So the page runs the game under the other name of this computer, where a browser gives it a process of its own, gets it ready while the first page is read, and keeps it loaded. The game can do the rest, such as with [`createRenderPipelineAsync`](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createRenderPipelineAsync).

**Ready before it is seen.** Chrome gives no frames to a frame with `display: none`, and one a second to one that is covered or fully transparent. So the page keeps the game nearly transparent until it is ready.

**No start in the middle of a word.** A game that compiles can still stop the page. So it begins a moment after the page opened, and only when nobody has touched a key or the mouse for a while.

**Only one place is asked at a time.** A browser writes an error for every address that it cannot reach. So the page asks its own server whether the game has started, and looks for the game only then.

**No jagged pictures.** When a browser shows a part of a large picture small, it skips dots. So the program cuts and shrinks each picture itself, and the browser gets the copy that fits. This needs [ImageMagick](https://imagemagick.org). Without it, pictures are shown whole.

**Close stays close.** Two options can only be compared at the same spot. So whoever came closer stays there until another question.

**Nothing said is lost.** The file is written after every change, and `<round>.history.jsonl` has every state that ever was. What could not be sent stays in the browser. The last page says that all is saved, so it comes only when the file has everything. Until then the page stays and says what is wrong. An older window cannot write over a newer one. Undo takes back a choice and keeps the words.

## Not there yet

- A game that is a window of its own, outside of the browser. The messages would do, but nothing carries them.
- A phone. The page rolls in a narrow window, but nobody has tested it with fingers.
- More than nine options in one question. The keys end there.
