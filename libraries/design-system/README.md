# screen-parts

Keys, sliders, a menu, a sheet of all keys, places to write and a loading cover, with one look. A page opens a screen and puts parts on it:

```ts
import { cap, keyHelp, openScreen } from "@melodic-software/design-system";

const screen = openScreen({ name: "lamp", styles: [new URL("./lamp.css", import.meta.url).href] });
const actions = [{ keys: ["l"], shown: "L", does: "Lamp on or off", group: "Lamp", press: turnLamp }];
const help = keyHelp({ actions, comfort: screen.comfort });

screen.add(cap({ words: "Lamp", shortcut: "L" }, turnLamp), help.node);
screen.listen(actions);
await screen.ready;
```

`npm run example --workspace libraries/design-system` opens a page to try them on.

- **A screen is a shadow root over the page.** Neither can disturb the styles or the keys of the other. A click goes through to the page, except on an element with the class `takes-hands`.
- **A held key acts once.** Only an action with `repeats: true` goes on while its key is down.
- **`keepKeys(true)`** gives every key to one screen, such as a question that has to be answered first. When several screens ask for it, the last one has the keys.
- **While a sheet or a menu is open,** no screen takes its keys, unless one of them keeps all keys.
- **`hearsInTurn: true`** is for a page with more listeners of its own. Such a screen hears a key when its turn comes, in the order in which everybody began to listen, also while it keeps all keys. The sheet of another screen does not stop it.
- **`styles` are for this screen alone.** They come last, so they win. A part of another package brings its own with `screen.wear(address)`.
- **A person chooses** the size of the letters and the amount of movement in the sheet of keys, for all screens of the page. `?letters=largest` in the address shows a page in that size and remembers nothing.
- **A wheel** says how many steps it was turned, and shows nothing by itself: answer with `show`.
- **`cap` takes looks** after its press: `small`, `square`, `go` for the one that most people came for, and `latch` for one that stays down, with `setLatched`. `setWords` changes its words. A key that the page places itself takes classes of its own as `class`, beside `words`.
- **A lever, a fader and a wheel** take `look: "small"` for a row with other things. A lever with long words takes `look: "roomy"`, and puts them under each other where it is too narrow. Call its `show` once it can be seen, because only then it can measure.

- **`slider`** is a fader with its value beside it, and a key that goes back to the usual one. `settle` is told once the hand lets go. `usualKey` is that key alone. Put neither into a `label`, because a click on the words would press the key.
- **A tip comes by itself** for everything that has a `title`: its words, and the shortcut that stands on it. It does not come when they stand there already.
- **`icon` and `cap` take a drawing** that only one page has as `{ name, lines }`, beside the names they know.
- **`staysInView(node)`** holds something still while two fingers enlarge the page, and `seeWholeAgain()` shows the whole page again. `openZoomPlace()` shows a picture or a plan whole, and larger on request.
- **On a phone** the keys show no shortcuts. `hasTouchKeys()` says whether somebody writes on the glass, and `isEnterToSend(event)` whether Enter ends what was written or begins a new line.

## Classes

A page may put these on elements of its own, and may place and size the node that a part gives it. What lies inside a part can change at any time, so no style and no code may count on it.

| Class | What it gives |
| --- | --- |
| `panel` | The painted plate that keys stand on |
| `sheet` | Pale paper, for a card or a `dialog` |
| `tray` | A dark field that holds what belongs together |
| `glass` | A dark window for figures and lists |
| `bar` | A row of keys. An `hr` parts them |
| `title`, `figures` | Large words. Numbers that stand under each other |
| `field` | An `input` to write in. For longer words, `draftField` keeps every letter |
| `notice`, `message` | A few words over the page. Words that take its place, such as why it did not open |
| `problem` | On a sheet: words that say what is wrong |
| `takes-hands` | Clicks stop here, and do not go through to the page |
| `down` | On a cap that is held right now |
| `no-shortcuts` | Hides the shortcuts on all keys inside |

A `kbd` looks like a key, and `data-other="B"` puts a small letter on an element.

## The look

The colors are data, in [`colors.json`](browser/theme/colors.json): `import colors from "@melodic-software/design-system/colors.json" with { type: "json" }`. The sizes and the pace stand in [`tokens.css`](browser/theme/tokens.css). To give a page a look of its own, set the same names in its `styles`:

```css
:host {
  --paint: #3a2c4d;
}
```

Everything keeps one of six distances: `--space-hair`, `--space-tight`, `--space-near`, `--space`, `--space-wide` and `--space-far`. Every size is a share of `--u`, the size of ordinary letters: 14 pixels in a small window, 16 at 1920 by 1080, 28 at 3840 by 2160.

Two more names shape a lever: `--lever-rim` is the room around its buttons, and `--lever-inset` how far its cap stays from the edge. `--raised` is the shadow of a key that is not pressed.

The host of a screen covers the window and lets every click through. No rule of the page can change that by accident, so there are names for it as well: `--screen-inset` and `--screen-height` say where it stands, such as above the keyboard of a phone, `--screen-behind` is its background, and `--screen-hands: auto` takes all clicks.

`tokenOf(node, "paint")` reads a name of the look for a canvas. A test measures whether every word can be read on what is behind it, by the contrast that [WCAG 2.2](https://www.w3.org/TR/WCAG22/#contrast-minimum) asks for.

## Serving it

Every file finds the others by `new URL(…, import.meta.url)`, so there is no list of files to copy.

- **Vite** finds them all, with `npm start` and in a build.
- **A server without a build step** sends the whole folder of the package under one address, takes the types out of `.ts` files, and names the package in an import map. It does the same for `@melodic-software/localization`.
- **A page in a single file** gets everything as one text from `lookText()` in `@melodic-software/design-system/look-text.ts`, with the letters in it.
- **A content security policy** needs no `'unsafe-inline'`. In a page that Vite has built, `style-src` has to allow `data:`, because Vite [writes small files into the script](https://vite.dev/config/build-options#build-assetsinlinelimit).

## Testing a page

`onScreen(folder)` in `@melodic-software/design-system/on-screen.ts` opens the pages of a package in a browser without a window, also those of a repository beside this one. An error on a page is an error of the test that opened it, and the page closes with that test. A page that a command serves is opened by its whole address, as `page`:

```ts
const { inBrowser, openPage } = await onScreen(`${import.meta.dirname}/..`);

test("the lamp goes out", inBrowser, async (t) => {
  const page = await openPage(t, { width: 1366, height: 768 });
  await page.keyboard.press("l");
});
```

This is not [capture](../../tools/page-audit/README.md). That is a command, which looks at a page from outside and gives back pictures and errors. A test has to hold on to the page, ask it something, act, and ask again.
