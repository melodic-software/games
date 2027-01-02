import { setTimeout } from "node:timers/promises";

import type { BrowserContext, Frame, Page } from "playwright-core";

import { mostPixelsBetweenClicks } from "../../browser/desk/wall.ts";
import { longestDoubleTapMilliseconds } from "../../browser/second-tap.ts";
import type { Point } from "./places.ts";

interface Node_ {
  readonly backendNodeId: number;
  readonly attributes?: readonly string[];
  readonly children?: readonly Node_[];
  readonly contentDocument?: Node_;
  readonly shadowRoots?: readonly Node_[];
}
export interface Person {
  press(name: string): Promise<void>;
  pressSlowly(name: string): Promise<void>;
  click(selector: string): Promise<void>;
  goToKey(name: string): Promise<void>;
  pressByKeyboard(name: string): Promise<void>;
  focused(): Promise<string>;
  seesKey(name: string): Promise<void>;
  seesNoKey(name: string): Promise<void>;
  mayMark(): Promise<void>;
  mark(x: number, y: number): Promise<void>;
  write(words: string): Promise<void>;
  hears(): Promise<string[]>;
  words(field: string): Promise<string>;
  isEmpty(field: string): Promise<void>;
  isAt(field: string, point: Point, gap: number): Promise<void>;
  isInWindow(field: string): Promise<void>;
  cornerOf(field: string): Promise<Point>;
  textSize(): Promise<number>;
  numbers(): Promise<string[]>;
  showsNumbers(): Promise<void>;
  shows(numbers: readonly string[]): Promise<void>;
  pinAt(number: string): Promise<Point>;
  isOff(name: string): Promise<void>;
  sees(words: string): Promise<void>;
  seesNoLonger(words: string, patience?: number): Promise<void>;
  seesAllSent(): Promise<void>;
  look<Result, Given = undefined>(
    find: (root: ShadowRoot, given: Given) => Result,
    given?: Given,
  ): Promise<Result>;
}
const patienceMilliseconds = 10_000;
const pauseMilliseconds = 20;

function hostIn(node: Node_): Node_ | undefined {
  if (node.attributes?.includes("data-screen-feedback")) {
    return node;
  }
  for (const child of node.children ?? []) {
    const found = hostIn(child);
    if (found) {
      return found;
    }
  }
  return undefined;
}

type Key = HTMLElement & Pick<HTMLInputElement, "disabled" | "value">;
interface Tool {
  readonly root: ShadowRoot;
  read(one: Element): string;
  words(): string;
  hasKey(name: string): boolean;
  key(name: string): Key;
  middleOf(one: Element): Promise<Point>;
}

function toolIn(root: ShadowRoot): Tool {
  const read = (one: Element): string =>
    // biome-ignore lint/performance/useDomNodeTextContent: false-positive: a person does not read what is hidden
    (one as HTMLElement).innerText;
  const namesOf = (one: Key): (string | null)[] => [
    one.ariaLabel ?? read(one).trim().split("\n")[0] ?? "",
    one.ariaLabel ?? read(one).trim().replaceAll(/\s+/g, " "),
    one.getAttribute("placeholder"),
  ];
  const find = (name: string): Key | undefined => {
    const keys = [
      ...root.querySelectorAll<Key>("button, textarea, input, label, [role=slider]"),
    ].filter((one) => one.checkVisibility() && !one.disabled);
    return (
      keys.find((one) => namesOf(one).includes(name)) ??
      keys.find((one) => namesOf(one).some((says) => says?.startsWith(name)))
    );
  };
  return {
    root,
    read,
    hasKey: (name) => find(name) !== undefined,
    words() {
      const unseen = new CSSStyleSheet();
      unseen.replaceSync("p.unseen, .tip { display: none !important }");
      const sheets = [...root.adoptedStyleSheets];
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
    async middleOf(one) {
      const middle = (): Point => {
        const box = one.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      };
      const { x: across, y: down } = middle();
      if (!one.contains(root.elementFromPoint(across, down))) {
        one.scrollIntoView({ block: "center" });
      }
      for (let last = middle(); ; ) {
        await new Promise((seen) => requestAnimationFrame(() => requestAnimationFrame(seen)));
        const now = middle();
        if (now.x === last.x && now.y === last.y) {
          return now;
        }
        last = now;
      }
    },
  };
}
function untilSo(root: ShadowRoot, isSo: () => boolean): Promise<boolean> {
  return new Promise((resolve) => {
    const isThere = (): boolean => root.host.isConnected;
    if (!isThere() || isSo()) {
      resolve(isThere());
      return;
    }
    const listening = new AbortController();
    const look = (): void => {
      if (!isThere() || isSo()) {
        changes.disconnect();
        removals.disconnect();
        listening.abort();
        resolve(isThere());
      }
    };
    const changes = new MutationObserver(look);
    const removals = new MutationObserver(() => isThere() || look());
    removals.observe(document, { subtree: true, childList: true });
    root.addEventListener("focusin", look, { signal: listening.signal });
    changes.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
  });
}

class NoTool extends Error {}
type LookIntoRoot = (source: string, given?: unknown) => Promise<unknown>;

async function lookByDriver(page: Page, looksAt: Page | Frame): Promise<LookIntoRoot> {
  const driver = await page.context().newCDPSession(looksAt);
  return async (source, given) => {
    const { root } = await driver.send("DOM.getDocument", { depth: -1, pierce: true });
    const [shadow] = hostIn(root as Node_)?.shadowRoots ?? [];
    if (!shadow) {
      throw new NoTool("The tool is not on the page.");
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
    longest = patienceMilliseconds,
  ): Promise<void> {
    const patience = new AbortController();
    const look = `function (given) {
      const tool = (${toolIn.toString()})(this);
      return (${untilSo.toString()})(this, () => (${isSo.toString()})(tool, given));
    }`;
    async function isSoNow(): Promise<boolean> {
      try {
        return (await call(look, given)) === true;
      } catch (error) {
        if (error instanceof NoTool) {
          return false;
        }
        throw error;
      }
    }
    async function untilSettled(): Promise<void> {
      while (!(patience.signal.aborted || (await isSoNow()))) {
        await setTimeout(pauseMilliseconds);
      }
    }
    const isTooLate = setTimeout(longest, undefined, patience).then(async () => {
      const [words, panel] = await ask(
        ({ root, words }) => [
          words().split(/\n+/),
          { ...root.querySelector<HTMLElement>(".desk")?.dataset },
        ],
        undefined,
      );
      throw new Error(`${wanted}. There is: ${words.join(" | ")}. Panel: ${JSON.stringify(panel)}`);
    });
    try {
      await Promise.race([untilSettled(), isTooLate]);
    } finally {
      patience.abort();
    }
  }

  async function placeOf(name: string): Promise<Point> {
    await person.seesKey(name);
    return ask(async (tool, wanted) => {
      const key = tool.key(wanted);
      const place = await tool.middleOf(key);
      if (key.contains(tool.root.elementFromPoint(place.x, place.y))) {
        return place;
      }
      key.scrollIntoView({ block: "center" });
      return tool.middleOf(key);
    }, name);
  }

  const fieldHears = (): Promise<void> =>
    settles(
      "A field that hears the keys",
      ({ root }) => root.activeElement?.matches("textarea, input") === true,
      undefined,
    );
  let lastPress = { name: "", x: 0, y: 0, at: Number.NEGATIVE_INFINITY };
  async function beNoDoubleTap(name: string, { x, y }: Point): Promise<void> {
    const isSamePlace = Math.hypot(x - lastPress.x, y - lastPress.y) < mostPixelsBetweenClicks;
    const left = lastPress.at + longestDoubleTapMilliseconds - performance.now();
    if (isSamePlace && name !== lastPress.name && left > 0) {
      await setTimeout(left);
    }
  }

  async function placeToPress(name: string): Promise<Point> {
    await beNoDoubleTap(name, await placeOf(name));
    return placeOf(name);
  }
  const person: Person = {
    look: async <Result, Given>(find: (root: ShadowRoot, given: Given) => Result, given?: Given) =>
      (await call(
        `function (given) { return (${find.toString()})(this, given); }`,
        given,
      )) as Result,
    sees: (words) => settles(words, (tool, wanted) => tool.words().includes(wanted), words),
    seesNoLonger: (words, patience) =>
      settles(`No ${words}`, (tool, unwanted) => !tool.words().includes(unwanted), words, patience),
    seesAllSent: () =>
      settles(
        "Nothing waits to be sent",
        ({ root }, signs) => {
          const rows = [...root.querySelectorAll(".thread .status")].map((one) => one.textContent);
          return !rows.some((row) => signs.some((sign) => row.startsWith(sign)));
        },
        ["Draft", "Sending"],
      ),
    async press(name) {
      const { x, y } = await placeToPress(name);
      await page.mouse.click(x, y);
      lastPress = { name, x, y, at: performance.now() };
    },
    async click(selector) {
      const { x, y } = await ask((tool, wanted) => {
        const found = tool.root.querySelector(wanted);
        if (!found) {
          throw new Error(`There is no ${wanted}`);
        }
        return tool.middleOf(found);
      }, selector);
      await page.mouse.click(x, y);
    },
    async pressSlowly(name) {
      const { x, y } = await placeToPress(name);
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.waitForTimeout(150);
      await page.mouse.up();
      lastPress = { name, x, y, at: performance.now() };
      await page.waitForTimeout(200);
    },
    async goToKey(name) {
      await person.seesKey(name);
      await ask((tool, wanted) => tool.key(wanted).focus(), name);
    },
    async pressByKeyboard(name) {
      await person.goToKey(name);
      await page.keyboard.press("Enter");
    },
    focused: () =>
      ask(({ root, read }) => {
        const { activeElement } = root;
        return activeElement ? (activeElement.ariaLabel ?? read(activeElement)) : "";
      }, undefined),
    seesKey: (name) => settles(`A key ${name}`, (tool, wanted) => tool.hasKey(wanted), name),
    seesNoKey: (name) =>
      settles(`No key ${name}`, (tool, unwanted) => !tool.hasKey(unwanted), name),
    async mayMark() {
      await Promise.all(
        page
          .frames()
          .map((frame) =>
            frame.waitForFunction(() => getComputedStyle(document.body).cursor === "crosshair"),
          ),
      );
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
      await fieldHears();
    },
    hears: () =>
      person.look((root) =>
        [...root.querySelectorAll('[role="status"]')]
          .map(({ textContent }) => textContent)
          .filter(Boolean),
      ),
    async write(words) {
      await fieldHears();
      await page.keyboard.type(words);
    },
    async words(field) {
      await person.seesKey(field);
      return ask((tool, name) => tool.key(name).value, field);
    },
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
    cornerOf: (field) =>
      ask((tool, name) => {
        const { x, y } =
          tool.key(name).closest(".editor")?.getBoundingClientRect() ?? new DOMRect();
        return { x, y };
      }, field),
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
        const { x, y, width } = pin.getBoundingClientRect();
        return { x: x + 0.6 * width, y: y + 0.6 * width };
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
            (one.ariaLabel ?? read(one)).includes(wanted),
          ),
        name,
      ),
  };
  return person;
}
