import type { Page } from "playwright-core";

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
  const settles = (words: string, isWanted: boolean): Promise<unknown> =>
    call(`function () {
      const read = () => [...this.children].map((one) => one.innerText).join("\\n");
      const isSo = () => read().includes(${JSON.stringify(words)}) === ${isWanted};
      return new Promise((resolve, reject) => {
        if (isSo()) return resolve();
        const changes = new MutationObserver(() => { if (isSo()) { changes.disconnect(); resolve(); } });
        changes.observe(this, { subtree: true, childList: true, characterData: true, attributes: true });
        setTimeout(() => reject(new Error(${JSON.stringify(`${words}: `)} + read())), ${patienceMilliseconds});
      });
    }`);

  const person: Person = {
    look: async <Result>(find: (root: ShadowRoot) => Result) =>
      (await call(`function () { return (${find.toString()})(this); }`)) as Result,
    sees: async (words) => void (await settles(words, true)),
    seesNoLonger: async (words) => void (await settles(words, false)),
    async press(name) {
      const at = (await call(`function () {
        const nameOf = (one) => one.ariaLabel ?? one.innerText.trim();
        const key = [...this.querySelectorAll("button, textarea")]
          .find((one) => one.checkVisibility() && nameOf(one).startsWith(${JSON.stringify(name)}));
        if (!key) throw new Error("There is no key " + ${JSON.stringify(name)});
        const { x, y, width, height } = key.getBoundingClientRect();
        return { x: x + width / 2, y: y + height / 2 };
      }`)) as { x: number; y: number };
      await page.mouse.click(at.x, at.y);
    },
    async mark(x, y) {
      await page.mouse.move(x, y);
      await page.mouse.click(x, y);
      await person.sees("Add");
    },
    write: (words) => page.keyboard.type(words),
  };
  return person;
}
