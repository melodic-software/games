import type { Page } from "playwright-core";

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
  /** Marks a place of the page with the mouse. The tool has to be active. */
  mark(x: number, y: number): Promise<void>;
  write(words: string): Promise<void>;
  /** What stands in a field. */
  words(field: string): Promise<string>;
  /** Waits until nothing stands in a field. */
  isEmpty(field: string): Promise<void>;
  /** The field stands beside this point, and does not cover it. */
  isAt(field: string, point: Point, gap: number): Promise<void>;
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

/** Someone who sees the window and has a mouse and keys. Only the driver can look into a closed root. */
export async function personAt(page: Page): Promise<Person> {
  const driver = await page.context().newCDPSession(page);

  async function call(source: string): Promise<unknown> {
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
  }
  const settles = (isSo: string, wanted: string): Promise<unknown> =>
    call(`function () {
      const root = this;
      const words = () => [...this.children].filter((one) => one.checkVisibility()).map((one) => one.innerText).join("\\n");
      const isSo = () => ${isSo};
      return new Promise((resolve, reject) => {
        if (isSo()) return resolve();
        const changes = new MutationObserver(() => { if (isSo()) { changes.disconnect(); resolve(); } });
        changes.observe(this, { subtree: true, childList: true, characterData: true, attributes: true });
        setTimeout(() => reject(new Error(${JSON.stringify(`${wanted}. There is: `)} + words())), ${patienceMilliseconds});
      });
    }`);
  const keyNamed = (name: string): string => `
    const root = this;
    const nameOf = (one) => one.ariaLabel ?? one.innerText.trim();
    const key = [...root.querySelectorAll("button, textarea")].find((one) => one.checkVisibility()
      && [nameOf(one), one.placeholder].some((says) => says?.startsWith(${JSON.stringify(name)})));
    if (!key) throw new Error("There is no key " + ${JSON.stringify(name)});`;

  const person: Person = {
    look: async <Result>(find: (root: ShadowRoot) => Result) =>
      (await call(`function () { return (${find.toString()})(this); }`)) as Result,
    sees: async (words) =>
      void (await settles(`words().includes(${JSON.stringify(words)})`, words)),
    seesNoLonger: async (words) =>
      void (await settles(`!words().includes(${JSON.stringify(words)})`, `No ${words}`)),
    async press(name) {
      const at = (await call(`function () {${keyNamed(name)}
        const { x, y, width, height } = key.getBoundingClientRect();
        return { x: x + width / 2, y: y + height / 2 };
      }`)) as { x: number; y: number };
      await page.mouse.click(at.x, at.y);
    },
    async mark(x, y) {
      // Why: a person sees the cursor change before they click, and each document hears of the tool by itself.
      await Promise.all(
        page
          .frames()
          .map((frame) =>
            frame.waitForFunction(() => getComputedStyle(document.body).cursor === "crosshair"),
          ),
      );
      await page.mouse.move(x, y);
      await page.mouse.click(x, y);
      await person.sees("Add");
    },
    write: (words) => page.keyboard.type(words),
    words: async (field) =>
      String(await call(`function () {${keyNamed(field)} return key.value; }`)),
    isEmpty: async (field) =>
      void (await settles(
        `(() => {${keyNamed(field)} return key.value === ""; })()`,
        `${field} is empty`,
      )),
    async isAt(field, { x, y }, gap) {
      const box = (await call(`function () {${keyNamed(field)}
        const { left, right, top, bottom } = key.closest(".editor").getBoundingClientRect();
        return { left, right, top, bottom };
      }`)) as { left: number; right: number; top: number; bottom: number };
      const across = Math.max(box.left - x, x - box.right);
      const down = Math.max(box.top - y, y - box.bottom);
      const far = Math.max(across, down);
      if (far <= 0 || far > gap * 2) {
        throw new Error(`The editor stands at ${JSON.stringify(box)}, the mark at ${x}, ${y}.`);
      }
    },
    isOff: async (name) =>
      void (await settles(
        `[...root.querySelectorAll('[aria-pressed="false"]')].some((one) => one.innerText.includes(${JSON.stringify(name)}))`,
        `${name} is up`,
      )),
  };
  return person;
}
