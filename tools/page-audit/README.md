# How capture works

`npm run toolbox -- capture --help` tells you what it takes. A first use, with the page of your own server:

```sh
npx playwright-core install chromium    # once on each computer
npm run toolbox -- capture --url http://localhost:5173 --folder .work/pictures
```

Look at the pictures it names, and read `errors` and `warnings`. With `errors`, the exit code is 1. Only what the steps reach is seen, measured and checked: a page with several views needs steps that open each. The parts of the answer are explained in `./schemas/captured.schema.json`, and every step in `./schemas/page-steps.schema.json`, each with an example beside it.

When nothing serves the page yet, let capture do it, on a free port. With `{data}` in the command, each size of each variant gets its own server and an empty folder for what it saves:

```sh
npm run toolbox -- capture --serve "node serve.ts --port {port} --saved {data}" --url "http://localhost:{port}/" --size 1920x1080,390x844 --folder .work/pictures
```

To see a page in many states, such as a figure from every side, name them all in one call. The browser starts once, and whoever takes turns at a graphics card needs one turn for all. `./schemas/examples/page-variants.example.json` shows the file:

```sh
npm run toolbox -- capture --url http://localhost:5173 --variants sides.variants.json --steps when-drawn.steps.json --wait 0 --folder .work/sides
```

Each variant is a new page at its own address and does the same steps. Begin these with a `waitFor` for the sign with which the page says that it is drawn. A variant whose sign never comes is named in `errors`, and the others are taken.

To prove that a change cannot be seen, take the pictures before and after it, and compare them in every dot. Take those before it more than once, because even a page that stands still can vary. Give each take a new folder, because a capture that fails leaves older pictures where they are:

```sh
npm run toolbox -- compare-pictures --before .work/first --before .work/second --after .work/changed
```

To find words that are cut off, leave their box, lie over each other or were never translated, let the same steps run in every size and with everything that the address can say:

```sh
npm run toolbox -- check-text --url http://localhost:5173 --steps every-view.steps.json --variants "letters=normal,largest&language=en,en-XA" --folder .work/faults
```

It checks the words at each picture step, and with `--folder` it takes a picture only where it found a fault. When two values would give the same file name, such as `a/b` and `a-b`, the later one ends in `~2`. Each fault is told once, with every moment in which it was seen. No faults does not mean that all is well in what it cannot judge:

- Words that a page paints into a canvas. Look at pictures of those.
- Words in an `iframe`. Check the address of the frame by itself.
- Words under a picture that fills the window and takes the clicks. It counts as solid, so they count as hidden, and nothing is said when they lie over each other.

Before you give somebody a link, let the page prove that it opens. The answer has a `link` only when no file was missing and nothing went wrong until the page was ready:

```sh
npm run toolbox -- check-link --url http://localhost:5173 --folder .work/link
```

On a computer with WSL, make Chrome on Windows the choice for all its captures: write `"browser": "windows-chrome"` into the settings of the person. [How tools fit together](../command-runner/README.md) says where they are. For a page without 3D, `--browser local-chromium` is then the quicker choice, because it takes all sizes together. What must also work elsewhere is looked at with `windows-edge`, `windows-firefox` and `linux-webkit`.

The rest of this file is for changing the tool.

## Adding a browser

Add one file to `../../libraries/browser-launcher/node/browsers/` that exports what `../../libraries/browser-launcher/node/browser-adapter.ts` asks for. The setting, its help and the checks follow by themselves. A clean-up that fails cannot hide the first failure.

## The page's own server

- **It lives no longer than capture**, whatever ends capture. `sh` runs the command beside a guard that waits for its input to close and then stops the whole group. That also happens after `kill -9`. A program that leaves the group, such as a daemon, is not stopped, and capture does not wait for it.
- **It is stopped by force**, as [Playwright's test runner](https://playwright.dev/docs/test-webserver) does unless told otherwise. What it saved is deleted anyway. If that fails, the answer has a warning.
- **It counts as ready when it answers**, with any status. An end before that is an error of the page, with the last words of the server. Later, only an exit code other than 0 is one, because some servers end when their page is done.
- **Without `{data}`, one server serves all sizes and variants.** Some servers refuse to run twice for one project, such as [Vite](https://vite.dev/guide/cli) since it has process locks. If one already runs, capture its address with `--url` alone.
- **`{data}` needs no quotes**, even when the path of the temporary folder has a space. In a command that is itself in quotes, as after `sh -c`, it needs quotes of its own.
- **It works in a shell only.** `--serve` runs any command, so MCP does not offer it. Whoever lets an agent use `capture` in a shell without asking allows that too.
- **Errors say `{port}`** where the number was, or each size and variant would seem to have an error of its own.

## For a program of your own

`@melodic-software/page-audit` has a door for each thing that another program may need:

| Door | What it is for |
| --- | --- |
| `../../libraries/browser-launcher/node/browsers.ts` | Drive a page yourself, for longer than a list of steps can: `browserNamed` opens each browser that `--browser` knows |
| `../../libraries/browser-launcher/node/newest-chromium.ts` | Find the Chromium that `local-chromium` uses, for a test that starts its own |
| `node/page-server.ts` | Start the server of a page, and stop it again |

```ts
await using cleanUp = new AsyncDisposableStack();
const browser = await (await browserNamed("local-chromium")).open(cleanUp);
```

What comes back is a [Browser of Playwright](https://playwright.dev/docs/api/class-browser). It closes with `cleanUp`. A signal ends the program without that, unless the program listens for it.

## A browser on Windows, from WSL

A browser only accepts debugger connections from its own computer, and WSL counts as another one. Two small scripts on the Windows side solve this.

- `relay.ps1` carries the connection over its input and output. It may die at any moment.
- `run-chromium.ps1` owns the life of Chrome or Edge, and `run-firefox.ps1` that of Firefox. The browser runs for as long as the script's input stays open. When capture ends for any reason, even `kill -9`, the input closes, and the script stops the process it started and deletes its folder. It never searches for processes, so it cannot stop someone else's.

Keep them apart. WSL ends a Windows program at once when it writes to a reader that is gone. A script that did both jobs died that way before cleaning up, and Chrome lived on. For the same reason the owner prints only when something fails.

Each run has its own folder and profile, and the browser picks its own free port, so runs cannot meet. The scripts are copied into that folder because PowerShell refuses unsigned scripts from a network path, which is how Windows sees WSL files.

A browser writes in places outside its profile, which it shares with the person's own:

- The lists of recent things in the taskbar, and the links in the Start menu. `restore-shortcuts.ps1` puts them back. It searches each file for the name of this run, at odd and even places and with one or two bytes for each letter, because Windows writes both.
- Checksums of settings in the registry, under the name of the profile. The usual name, `Default`, is the person's own, so captures use `Agents` and delete that key. Edge also leaves marks beside it, and those that are new go.

Firefox needs more:

- **It is a copy without its updater,** so the installed one is only read. One runs at a time, because two could not tell whose notes in Windows to remove.
- **It runs on a desktop that nobody sees.** Without any window it would not draw with the graphics card.
- **The relay has the same port number.** Firefox refuses a connection that names another one.
- **`announce-address.ts` is started in its place,** because Playwright only drives a Firefox that it started itself.
- **Its dots are those of the page.** Otherwise it follows the scale of the Windows screen without telling the page.

No automatic test starts them, because they take the graphics card of whoever works at that computer. After a change, run `npm run test:windows --workspace tools/page-audit` there.

## Choices that look odd

- **Sizes are taken together only when drawn in software.** They share the processors then, and frame times mean nothing anyway. With a graphics card they would slow each other down, so they wait for each other. Each page keeps its full time either way, because errors are caught during it.
- **Sizes taken together each get a browser of their own.** All pages of one browser share its clipboard, so one size would paste what another one copied. They would also wait for each other to draw 3D. One more browser starts in a tenth of a second. The variants of a page wait for each other, so there are never more browsers than sizes. Only the clipboard and what the page saves on its server can reach the next one.
- **`--variants` takes a file here and a list of values in `check-text`.** That one checks every combination. A picture needs a name that somebody chose, and its values may hold commas.
- **`check-text` opens four pages at once, even with a graphics card.** It measures no times, and a full check can be a hundred moments. A heavy page then needs longer to load, so its `--patience` is longer than that of `capture`. The four then share one browser and its clipboard, so steps that copy and paste belong into a run with one size and one variant, or with `--browser local-chromium`.
- **`check-text` waits a third of a second before each check**, and then for all that slides or fades to arrive, at most five seconds. What never ends, such as a wheel that turns, is not waited for.
- **`check-link` calls a page ready when nothing has been loading for a second.** A stream that stays open, such as news from a server or a film, does not count. A page that goes on building after that needs a sign, with `--ready`.
- **`check-text` measures in dots of the window.** `getBoundingClientRect` counts `transform` and `zoom`, but `offsetWidth`, `clientWidth` and `fontSize` leave them out and are multiplied first.
- **`check-text` looks through mist, sparks and dark rims.** That is a layer over the whole window that is faint, or that has no solid color and is a canvas, a gradient with a see-through color or a picture that lets clicks through. A smaller one counts as solid.
- **`check-text` expects no whole words in Chinese, Japanese, Korean, Thai, Lao, Khmer and Burmese.** [Their lines may end where no space is](https://www.w3.org/International/articles/typography/linebreak), so `split-word` and `lonely-word` say nothing about them.
- **`check-text` passes over what is meant**: a head that stays while its list rolls under it, a menu that opens over the page, the page under an open dialog, and a field that somebody writes in.
- **`check-text` passes over words that only screen readers get**: in a box of one dot, or more than a whole window out of sight. A box that can be rolled sideways still counts as cutting its words, because nobody rolls sideways to read one.
- **An error of the page is part of the answer**, so a size or variant that fails does not stop the others. Only what stops the browser ends the capture.
- **A page is asked now and then whether it still answers.** Playwright presses keys and moves the mouse without a time limit, so a game that loops forever at a key would never end a capture. It is asked once for each `--patience`, because every question costs the page time.
- **No picture is "nearly the same".** `compare-pictures` has no tolerance. Whoever wants one has to look.
- **A picture that was cut off is refused**, such as one from a full disk. Two of them can be equal and still show nothing.
- **A page that never gives the same picture twice is `moving`**, even if one of its pictures returns. Such pictures tell nothing about the next one.
- **Bytes are compared before dots**, because reading a PNG takes far longer.
- **The graphics card is the browser's own answer** in Chrome and Edge, not a guess from the page. A page can ask for a card that did not draw it. Firefox tells only its pages, and only the family of the card. WebKit tells nobody, so it counts as software.
- **Software drawing is also a warning.** Another program can pass `warnings` on without knowing what a graphics card is.
- **Pages only believe that they lock the mouse.** Chrome on Windows would confine the real one, even without a visible window.
- **A missing `/favicon.ico` is no error.** Browsers ask for it on their own, so such a page is not broken.
- **Taps last 80 milliseconds.** A game that checks keys once a frame would miss an instant one.
- **The newest installed Chromium is used**, even if Playwright expects another one. That saves a download.
- **Interrupts are handled here, not by Playwright**, whose own handling leaves a Chromium folder behind.
- **A browser of this computer keeps its files in one folder**, and a small shell beside it waits for capture to end. So even after `kill -9` that folder is gone within a few seconds, like the one that `{data}` stands for. The shell sweeps several times, because a browser that is still dying may write once more. The folder has a short name, because Chromium puts a socket into it, and the path of a socket has room for about a hundred letters. Playwright takes that folder from the environment of the process, so browsers start one after the other.
