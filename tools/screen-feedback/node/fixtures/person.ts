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
  press(name: string): Promise<void>;
  click(selector: string): Promise<void>;
  goToKey(name: string): Promise<void>;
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
  seesNoLonger(words: string): Promise<void>;
  look<Result>(find: (root: ShadowRoot) => Result): Promise<Result>;
}
const patienceMilliseconds = 10_000;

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

type Key = HTMLButtonElement | HTMLTextAreaElement;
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
    one.getAttribute("placeholder"),
  ];
  const find = (name: string): Key | undefined => {
    const keys = [...root.querySelectorAll<Key>("button, textarea")].filter(
      (one) => one.checkVisibility() && !one.disabled,
    );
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
function untilSo(root: ShadowRoot, isSo: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    if (isSo()) {
      resolve();
      return;
    }
    const listening = new AbortController();
    const look = (): void => {
      if (isSo()) {
        changes.disconnect();
        listening.abort();
        resolve();
      }
    };
    const changes = new MutationObserver(look);
    root.addEventListener("focusin", look, { signal: listening.signal });
    changes.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
  });
}

type LookIntoRoot = (source: string, given?: unknown) => Promise<unknown>;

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
  ): Promise<void> {
    const settled = call(
      `function (given) {
        const tool = (${toolIn.toString()})(this);
        return (${untilSo.toString()})(this, () => (${isSo.toString()})(tool, given));
      }`,
      given,
    );
    const patience = new AbortController();
    const isTooLate = setTimeout(patienceMilliseconds, undefined, patience).then(async () => {
      const isSoNow = await call(
        `function (given) { return (${isSo.toString()})((${toolIn.toString()})(this), given); }`,
        given,
      );
      const about = await ask(
        ({ root }) => ({
          isConnected: root.host.isConnected,
          isOpen: root.host.matches(":popover-open"),
          keys: [...root.querySelectorAll("button, textarea")]
            .filter((one) => one.checkVisibility())
            .map(
              (one) =>
                `${one.ariaLabel ?? one.textContent}${one.matches(":disabled") ? " (off)" : ""}`,
            )
            .join(" / "),
          size: `${innerWidth} x ${innerHeight}`,
          animations: root.getAnimations().length,
          trace: (Reflect.get(root, "trace") as string[] | undefined)?.slice(-24),
        }),
        undefined,
      );
      process.stderr.write(`SEEN ${wanted}: is so now ${isSoNow}, ${JSON.stringify(about)}\n`);
      throw new Error(`${wanted}. There is: ${await ask((tool) => tool.words(), undefined)}`);
    });
    try {
      await Promise.race([settled, isTooLate]);
    } finally {
      patience.abort();
    }
  }

  await call(`function () {
    const begun = performance.now();
    this.trace = [];
    const note = (words) => this.trace.push(Math.round(performance.now() - begun) + " " + words);
    const nameOf = (one) => one?.ariaLabel || one?.textContent?.slice(0, 20) || one?.localName;
    for (const kind of ["pointerdown", "click"])
      this.addEventListener(kind, (event) => note(kind + " " + nameOf(event.target.closest("button") ?? event.target) + " at " + event.clientX + "," + event.clientY), true);
    new MutationObserver((all) => all.forEach(({ target }) => note("folded " + target.hasAttribute("data-folded")))).observe(this, { subtree: true, attributeFilter: ["data-folded"] });
  }`);
  const person: Person = {
    look: async <Result>(find: (root: ShadowRoot) => Result) =>
      (await call(`function () { return (${find.toString()})(this); }`)) as Result,
    sees: (words) => settles(words, (tool, wanted) => tool.words().includes(wanted), words),
    seesNoLonger: (words) =>
      settles(`No ${words}`, (tool, unwanted) => !tool.words().includes(unwanted), words),
    async press(name) {
      await person.seesKey(name);
      const { x, y } = await ask((tool, wanted) => tool.middleOf(tool.key(wanted)), name);
      await page.mouse.click(x, y);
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
    async goToKey(name) {
      await person.seesKey(name);
      await ask((tool, wanted) => tool.key(wanted).focus(), name);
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
      await settles(
        "A field that hears the keys",
        ({ root }) => root.activeElement?.matches("textarea") === true,
        undefined,
      );
    },
    hears: () =>
      person.look((root) =>
        [...root.querySelectorAll('[role="status"]')]
          .map(({ textContent }) => textContent)
          .filter(Boolean),
      ),
    write: (words) => page.keyboard.type(words),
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
