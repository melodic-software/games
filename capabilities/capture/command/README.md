# How capture works

`npm run toolbox -- capture --help` tells you what it takes. A first use, with the page of your own server:

```sh
npx playwright-core install chromium    # once on each computer
npm run toolbox -- capture --url http://localhost:5173 --folder .work/pictures
```

Look at the pictures it names, and read `errors` and `warnings`. With `errors`, the exit code is 1. Only what the steps reach is seen, measured and checked: a page with several views needs steps that open each. The parts of the answer are explained in `../contract/captured.schema.json`, and every step in `../contract/page-steps.schema.json`, each with an example beside it.

On a computer with WSL, make Chrome on Windows the choice for all its captures: write `"browser": "windows-chrome"` into the settings of the person. [How tools fit together](../../toolbox/command/README.md) says where they are.

The rest of this file is for changing the tool.

## Adding a browser

Add one file to `browsers/` that exports what `browser-adapter.ts` asks for. The setting, its help and the checks follow by themselves.

- Hand each clean-up to `cleanUp` before waiting for anything. It runs after success, failure and interruption alike, and no failure in it can hide the first one.
- Set `needsGraphicsCard` if people choose this browser for its real graphics. It then refuses to run in software instead of misleading them.

## Chrome on Windows, from WSL

Chrome only accepts debugger connections from its own computer, and WSL counts as another one. Two small scripts on the Windows side solve this.

- `relay.ps1` carries the connection over its input and output. It may die at any moment.
- `run-chrome.ps1` owns Chrome's life. Chrome runs for as long as the script's input stays open. When capture ends for any reason, even `kill -9`, the input closes, and the script stops the process it started and deletes its folder. It never searches for Chrome processes, so it cannot stop someone else's.

Keep them apart. WSL ends a Windows program at once when it writes to a reader that is gone. A script that did both jobs died that way before cleaning up, and Chrome lived on. For the same reason `run-chrome.ps1` prints only when something fails.

Each run has its own folder and profile, and Chrome picks its own free port, so runs cannot meet. The scripts are copied into that folder because PowerShell refuses unsigned scripts from a network path, which is how Windows sees WSL files.

Chrome writes in two places outside its profile, which it shares with the person's own Chrome:

- The lists of recent things in the taskbar. `jump-lists.ps1` puts them back. It searches each file for the name of this run, at odd and even places and with one or two bytes for each letter, because Windows writes both.
- Checksums of settings in the registry, under the name of the profile. The usual name, `Default`, is the person's own, so captures use `Agents` and delete that key.

No automatic test starts it, because it takes the graphics card of whoever works at that computer. After a change, run `npm run test:windows-chrome --workspace capabilities/capture/command` there.

## Choices that look odd

- **The graphics card is Chrome's own answer**, not a guess from the page. A page can ask for a card that did not draw it.
- **Software drawing is also a warning.** Another program can pass `warnings` on without knowing what a graphics card is.
- **Pages only believe that they lock the mouse.** Chrome on Windows would confine the real one, even without a visible window.
- **Taps last 80 milliseconds.** A game that checks keys once a frame would miss an instant one.
- **The newest installed Chromium is used**, even if Playwright expects another one. That saves a download.
- **Interrupts are handled here, not by Playwright**, whose own handling leaves a Chromium folder behind.

## Known limit

`kill -9` on a capture with `local-chromium` stops the browser, but leaves Playwright's folder in the temporary folder.
