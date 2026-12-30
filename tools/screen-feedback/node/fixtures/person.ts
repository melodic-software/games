import { setTimeout } from "node:timers/promises";

import type { BrowserContext, Frame, Page } from "playwright-core";

import type { Point } from "./places.ts";

interface Node_ {
  readonly backendNodeId: number;
  readonly attributes?: readonly string[];
  readonly children?: readonly Node_[];
  readonly contentDocument?: Node_;
  readonly shadowRoots?: readonly Node_[];
}
export interface Person {
  /** Presses a key of the tool with the mouse, by the name that a person reads. */
  press(name: string): Promise<void>;
  /** Waits until there is no such key. */
  seesNoKey(name: string): Promise<void>;
  /** Waits until a tool is active in every document. */
  mayMark(): Promise<void>;
  /** Marks a place of the page with the mouse. The tool has to be active. */
  mark(x: number, y: number): Promise<void>;
  write(words: string): Promise<void>;
  /** What a screen reader was told last, by each part that speaks. */
  hears(): Promise<string[]>;
  /** What stands in a field. */
  words(field: string): Promise<string>;
  /** Waits until nothing stands in a field. */
  isEmpty(field: string): Promise<void>;
  /** Waits until the editor stands beside this point, and does not cover it. */
  isAt(field: string, point: Point, gap: number): Promise<void>;
  /** Waits until the editor stands in the window with its whole width. */
  isInWindow(field: string): Promise<void>;
  /** Of the name of the tool, in pixels. */
  textSize(): Promise<number>;
  /** The numbers that stand on the page. */
  numbers(): Promise<string[]>;
  /** Waits until there is one. */
  showsNumbers(): Promise<void>;
  /** Waits until exactly these stand on the page. */
  shows(numbers: readonly string[]): Promise<void>;
  /** Where the mark with this number begins. */
  pinAt(number: string): Promise<Point>;
  /** Waits until a key that can stay down is up. */
  isOff(name: string): Promise<void>;
  /** Waits until the tool shows these words. */
  sees(words: string): Promise<void>;
  seesNoLonger(words: string): Promise<void>;
  /** What a function finds in the closed root of the tool. */
  look<Result>(find: (root: ShadowRoot) => Result): Promise<Result>;
}
const patienceMilliseconds = 10_000;

function hostIn(node: Node_): Node_ | undefined {
  if (node.attributes?.includes("data-screen-feedback")) {
    return node;
  }
  // Why: a frame has a tool of its own, and this looks for the one of the outermost document.
  for (const child of node.children ?? []) {
    const found = hostIn(child);
    if (found) {
      return found;
    }
  }
  return undefined;
}

type LookIntoRoot = (source: string) => Promise<unknown>;

// Why: only the driver can look into a closed root, and only that of Chromium.
async function lookByDriver(page: Page, looksAt: Page | Frame): Promise<LookIntoRoot> {
  const driver = await page.context().newCDPSession(looksAt);
  return async (source) => {
    const { root } = await driver.send("DOM.getDocument", { depth: -1, pierce: true });
    const [shadow] = hostIn(root as Node_)?.shadowRoots ?? [];
    if (!shadow) {
      throw new Error("The tool is not on the page.");
    }
    const { object } = await driver.send("DOM.resolveNode", {
      backendNodeId: shadow.backendNodeId,
    });
    const { result, exceptionDetails } = await driver.send("Runtime.callFunctionOn", {
      objectId: object.objectId ?? "",
      functionDeclaration: source,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    }
    return result.value;
  };
}
const nameOfRoot = "rootOfScreenFeedback";
/** For the other browsers: before the page begins, so that a closed root is noted when it is made. */
export const noteRoots = (context: BrowserContext): Promise<unknown> =>
  context.addInitScript((name) => {
    const { attachShadow } = Element.prototype;
    Element.prototype.attachShadow = function (options) {
      const root = attachShadow.call(this, options);
      if (this.matches("[data-screen-feedback]")) {
        Reflect.set(globalThis, name, root);
      }
      return root;
    };
  }, nameOfRoot);
const lookByNote =
  (page: Page): LookIntoRoot =>
  (source) =>
    page.evaluate(`(${source}).call(${nameOfRoot})`);

/** Someone who sees the window and has a mouse and keys. Give a frame to look at the tool in it. */
export async function personAt(page: Page, looksAt: Page | Frame = page): Promise<Person> {
  const kind = page.context().browser()?.browserType().name() ?? "chromium";
  const call = kind === "chromium" ? await lookByDriver(page, looksAt) : lookByNote(page);
  // Why: what only a screen reader gets would pass for something that can be seen. A style sheet hides it without a change that an observer would hear.
  const words = `() => {
    const unseen = new CSSStyleSheet();
    unseen.replaceSync("p.unseen { display: none !important }");
    const sheets = root.adoptedStyleSheets;
    root.adoptedStyleSheets = [...sheets, unseen];
    const seen = [...root.children].filter((one) => one.checkVisibility()).map((one) => one.innerText).join("\\n");
    root.adoptedStyleSheets = sheets;
    return seen;
  }`;
  async function settles(isSo: string, wanted: string): Promise<void> {
    const settled = call(`function () {
      const root = this;
      const words = ${words};
      const isSo = () => ${isSo};
      return new Promise((resolve) => {
        if (isSo()) return resolve();
        const changes = new MutationObserver(() => { if (isSo()) { changes.disconnect(); resolve(); } });
        changes.observe(this, { subtree: true, childList: true, characterData: true, attributes: true });
      });
    }`);
    // Why: the clock of the page can stand still, and a test may move it.
    const patience = new AbortController();
    const isTooLate = setTimeout(patienceMilliseconds, undefined, patience).then(async () => {
      const shown = await call(`function () { const root = this; return (${words})(); }`);
      throw new Error(`${wanted}. There is: ${shown}`);
    });
    try {
      await Promise.race([settled, isTooLate]);
    } finally {
      patience.abort();
    }
  }
  const keyNamed = (name: string): string => `
    const root = this;
    const nameOf = (one) => one.ariaLabel ?? one.innerText.trim();
    const key = [...root.querySelectorAll("button, textarea")].find((one) => one.checkVisibility()
      && [nameOf(one), one.placeholder].some((says) => says?.startsWith(${JSON.stringify(name)})));
    if (!key) throw new Error("There is no key " + ${JSON.stringify(name)});`;

  const person: Person = {
    look: async <Result>(find: (root: ShadowRoot) => Result) =>
      (await call(`function () { return (${find.toString()})(this); }`)) as Result,
    sees: (words) => settles(`words().includes(${JSON.stringify(words)})`, words),
    seesNoLonger: (words) => settles(`!words().includes(${JSON.stringify(words)})`, `No ${words}`),
    async press(name) {
      await settles(
        `(() => { try { ${keyNamed(name)} return true; } catch { return false; } })()`,
        `A key ${name}`,
      );
      const at = (await call(`function () {${keyNamed(name)}
        const { x, y, width, height } = key.getBoundingClientRect();
        return { x: x + width / 2, y: y + height / 2 };
      }`)) as { x: number; y: number };
      await page.mouse.click(at.x, at.y);
    },
    seesNoKey: (name) =>
      settles(
        `(() => { try { ${keyNamed(name)} return false; } catch { return true; } })()`,
        `No key ${name}`,
      ),
    async mayMark() {
      // Why: a person sees the cursor change before they click, and each document hears of the tool by itself.
      await Promise.all(
        page
          .frames()
          .map((frame) =>
            frame.waitForFunction(() => getComputedStyle(document.body).cursor === "crosshair"),
          ),
      );
      // Why: the browser sends a click to the page around a frame until both have painted the frame.
      for (const frame of page.frames().toReversed()) {
        await frame.evaluate(
          () => new Promise((seen) => requestAnimationFrame(() => requestAnimationFrame(seen))),
        );
      }
    },
    async mark(x, y) {
      await person.mayMark();
      await page.mouse.move(x, y);
      await page.mouse.click(x, y);
      await person.sees("Add");
    },
    hears: () =>
      person.look((root) =>
        [...root.querySelectorAll('[role="status"]')]
          .map(({ textContent }) => textContent)
          .filter(Boolean),
      ),
    write: (words) => page.keyboard.type(words),
    words: async (field) =>
      String(await call(`function () {${keyNamed(field)} return key.value; }`)),
    isEmpty: (field) =>
      settles(`(() => {${keyNamed(field)} return key.value === ""; })()`, `${field} is empty`),
    isAt: (field, { x, y }, gap) =>
      settles(
        `(() => {${keyNamed(field)}
          const { left, right, top, bottom } = key.closest(".editor").getBoundingClientRect();
          const far = Math.max(left - ${x}, ${x} - right, top - ${y}, ${y} - bottom);
          return far > 0 && far <= ${2 * gap};
        })()`,
        `${field} is beside ${x}, ${y}`,
      ),
    isInWindow: (field) =>
      settles(
        `(() => {${keyNamed(field)}
          const { left, right } = key.closest(".editor").getBoundingClientRect();
          return left >= 0 && right <= innerWidth;
        })()`,
        `${field} is in the window`,
      ),
    textSize: () =>
      person.look((root) =>
        Number.parseFloat(getComputedStyle(root.querySelector(".title") ?? root.host).fontSize),
      ),
    showsNumbers: () =>
      settles(
        '[...root.querySelectorAll(".pin")].some((one) => one.checkVisibility())',
        "A number",
      ),
    shows: (numbers) =>
      settles(
        `[...root.querySelectorAll(".pin")].filter((one) => one.checkVisibility())
          .map((one) => one.textContent).toSorted().join() === ${JSON.stringify(numbers.join())}`,
        `The numbers ${numbers.join()}`,
      ),
    pinAt: async (number) =>
      (await call(`function () {
        const pin = [...this.querySelectorAll(".pin")].find((one) => one.textContent === ${JSON.stringify(number)});
        return { x: Number.parseFloat(pin.style.left), y: Number.parseFloat(pin.style.top) };
      }`)) as Point,
    numbers: () =>
      person.look((root) =>
        [...root.querySelectorAll(".pin")]
          .filter((pin) => pin.checkVisibility())
          .map((pin) => pin.textContent),
      ),
    isOff: (name) =>
      settles(
        `[...root.querySelectorAll('[aria-pressed="false"]')].some((one) => one.innerText.includes(${JSON.stringify(name)}))`,
        `${name} is up`,
      ),
  };
  return person;
}
