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

type Key = HTMLButtonElement | HTMLTextAreaElement;
interface Tool {
  readonly root: ShadowRoot;
  read(one: Element): string;
  words(): string;
  hasKey(name: string): boolean;
  key(name: string): Key;
}

// Why: this function, the next one and those that are given to "ask" and "settles" run in the page. They reach nothing here, so what they need is handed to them as a value and never written into their text.
function toolIn(root: ShadowRoot): Tool {
  const read = (one: Element): string =>
    // biome-ignore lint/performance/useDomNodeTextContent: false-positive: a person does not read what is hidden
    (one as HTMLElement).innerText;
  const find = (name: string): Key | undefined =>
    [...root.querySelectorAll<Key>("button, textarea")].find(
      (one) =>
        one.checkVisibility() &&
        [one.ariaLabel ?? read(one).trim(), one.getAttribute("placeholder")].some((says) =>
          says?.startsWith(name),
        ),
    );
  return {
    root,
    read,
    hasKey: (name) => find(name) !== undefined,
    // Why: what only a screen reader gets would pass for something that can be seen. A style sheet hides it without a change that an observer would hear.
    words() {
      const unseen = new CSSStyleSheet();
      unseen.replaceSync("p.unseen { display: none !important }");
      const sheets = root.adoptedStyleSheets;
      root.adoptedStyleSheets = [...sheets, unseen];
      const seen = [...root.children]
        .filter((one) => one.checkVisibility())
        .map(read)
        .join("\n");
      root.adoptedStyleSheets = sheets;
      return seen;
    },
    key(name) {
      const found = find(name);
      if (!found) {
        throw new Error(`There is no key ${name}`);
      }
      return found;
    },
  };
}
function untilSo(root: ShadowRoot, isSo: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    if (isSo()) {
      resolve();
      return;
    }
    const changes = new MutationObserver(() => {
      if (isSo()) {
        changes.disconnect();
        resolve();
      }
    });
    changes.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
  });
}

type LookIntoRoot = (source: string, given?: unknown) => Promise<unknown>;

// Why: only the driver can look into a closed root, and only that of Chromium.
async function lookByDriver(page: Page, looksAt: Page | Frame): Promise<LookIntoRoot> {
  const driver = await page.context().newCDPSession(looksAt);
  return async (source, given) => {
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
      arguments: [{ value: given }],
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
  async (source, given) => {
    const find = await page.evaluateHandle<(this: unknown, given: unknown) => unknown>(
      `(${source})`,
    );
    return page.evaluate(([run, name, value]) => run.call(Reflect.get(globalThis, name), value), [
      find,
      nameOfRoot,
      given,
    ] as const);
  };

/** Someone who sees the window and has a mouse and keys. Give a frame to look at the tool in it. */
export async function personAt(page: Page, looksAt: Page | Frame = page): Promise<Person> {
  const kind = page.context().browser()?.browserType().name() ?? "chromium";
  const call = kind === "chromium" ? await lookByDriver(page, looksAt) : lookByNote(page);
  const ask = async <Given, Result>(
    find: (tool: Tool, given: Given) => Result,
    given: Given,
  ): Promise<Result> =>
    (await call(
      `function (given) { return (${find.toString()})((${toolIn.toString()})(this), given); }`,
      given,
    )) as Result;
  async function settles<Given>(
    wanted: string,
    isSo: (tool: Tool, given: Given) => boolean,
    given: Given,
  ): Promise<void> {
    const settled = call(
      `function (given) {
        const tool = (${toolIn.toString()})(this);
        return (${untilSo.toString()})(this, () => (${isSo.toString()})(tool, given));
      }`,
      given,
    );
    // Why: the clock of the page can stand still, and a test may move it.
    const patience = new AbortController();
    const isTooLate = setTimeout(patienceMilliseconds, undefined, patience).then(async () => {
      throw new Error(`${wanted}. There is: ${await ask((tool) => tool.words(), undefined)}`);
    });
    try {
      await Promise.race([settled, isTooLate]);
    } finally {
      patience.abort();
    }
  }

  const person: Person = {
    look: async <Result>(find: (root: ShadowRoot) => Result) =>
      (await call(`function () { return (${find.toString()})(this); }`)) as Result,
    sees: (words) => settles(words, (tool, wanted) => tool.words().includes(wanted), words),
    seesNoLonger: (words) =>
      settles(`No ${words}`, (tool, unwanted) => !tool.words().includes(unwanted), words),
    async press(name) {
      await settles(`A key ${name}`, (tool, wanted) => tool.hasKey(wanted), name);
      // Why: what has just opened may still move, and a person clicks where they see the key.
      const { x, y } = await ask(async (tool, wanted) => {
        const key = tool.key(wanted);
        const middle = (): Point => {
          const box = key.getBoundingClientRect();
          return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        };
        for (let last = middle(); ; ) {
          await new Promise((seen) => requestAnimationFrame(() => requestAnimationFrame(seen)));
          const now = middle();
          if (now.x === last.x && now.y === last.y) {
            return now;
          }
          last = now;
        }
      }, name);
      await page.mouse.click(x, y);
    },
    seesNoKey: (name) =>
      settles(`No key ${name}`, (tool, unwanted) => !tool.hasKey(unwanted), name),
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
    words: (field) => ask((tool, name) => tool.key(name).value, field),
    isEmpty: (field) =>
      settles(`${field} is empty`, (tool, name) => tool.key(name).value === "", field),
    isAt: (field, { x, y }, gap) =>
      settles(
        `${field} is beside ${x}, ${y}`,
        (tool, near) => {
          const editor = tool.key(near.field).closest(".editor");
          if (!editor) {
            return false;
          }
          const { left, right, top, bottom } = editor.getBoundingClientRect();
          const far = Math.max(left - near.x, near.x - right, top - near.y, near.y - bottom);
          return far > 0 && far <= 2 * near.gap;
        },
        { field, x, y, gap },
      ),
    isInWindow: (field) =>
      settles(
        `${field} is in the window`,
        (tool, name) => {
          const box = tool.key(name).closest(".editor")?.getBoundingClientRect();
          return box !== undefined && box.left >= 0 && box.right <= innerWidth;
        },
        field,
      ),
    textSize: () =>
      person.look((root) =>
        Number.parseFloat(getComputedStyle(root.querySelector(".title") ?? root.host).fontSize),
      ),
    showsNumbers: () =>
      settles(
        "A number",
        ({ root }) => [...root.querySelectorAll(".pin")].some((one) => one.checkVisibility()),
        undefined,
      ),
    shows: (numbers) =>
      settles(
        `The numbers ${numbers.join()}`,
        ({ root }, wanted) =>
          [...root.querySelectorAll(".pin")]
            .filter((one) => one.checkVisibility())
            .map((one) => one.textContent)
            .toSorted((one, other) => Number(one) - Number(other))
            .join() === wanted,
        numbers.join(),
      ),
    pinAt: (number) =>
      ask(({ root }, wanted) => {
        const pin = [...root.querySelectorAll<HTMLElement>(".pin")].find(
          (one) => one.textContent === wanted,
        );
        if (!pin) {
          throw new Error(`There is no mark ${wanted}`);
        }
        return { x: Number.parseFloat(pin.style.left), y: Number.parseFloat(pin.style.top) };
      }, number),
    numbers: () =>
      person.look((root) =>
        [...root.querySelectorAll(".pin")]
          .filter((pin) => pin.checkVisibility())
          .map((pin) => pin.textContent),
      ),
    isOff: (name) =>
      settles(
        `${name} is up`,
        ({ root, read }, wanted) =>
          [...root.querySelectorAll('[aria-pressed="false"]')].some((one) =>
            read(one).includes(wanted),
          ),
        name,
      ),
  };
  return person;
}
