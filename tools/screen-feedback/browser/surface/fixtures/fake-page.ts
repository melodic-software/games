import { registerHooks } from "node:module";

export class Element {
  readonly localName: string;
  readonly children: Element[] = [];
  parentElement: Element | null = null;
  shadowRoot: ShadowRoot | null = null;
  root: ShadowRoot | undefined;
  value = "";
  textContent = "";
  isContentEditable = false;
  selectedOptions: { label: string; value: string }[] = [];
  id = "";
  role = null;

  constructor(localName: string) {
    this.localName = localName;
  }
  matches(selectors: string): boolean {
    return selectors
      .split(/,\s*/)
      .some((one) => one === this.localName || one.startsWith(`${this.localName}:not(`));
  }
  closest(selectors: string): Element | null {
    return this.matches(selectors) ? this : (this.parentElement?.closest(selectors) ?? null);
  }
  getRootNode(): unknown {
    return this.root ?? { children: [this] };
  }
  getAttribute(): null {
    return null;
  }
  querySelectorAll(): Element[] {
    return [];
  }
}
class ShadowRoot {
  readonly host: Element;
  readonly children: Element[];
  constructor(host: Element, children: Element[]) {
    this.host = host;
    this.children = children;
  }
  querySelectorAll(): Element[] {
    return this.children;
  }
}
export function attach(host: Element, ...children: Element[]): void {
  host.shadowRoot = new ShadowRoot(host, children);
  for (const child of children) {
    child.root = host.shadowRoot;
  }
}

const stubs: Readonly<Record<string, string>> = {
  "look-at.ts": `export const rectAround = () => ({});`,
  "page-text.ts": `export const alsoTyped = ""; export const readPage = () => ({ page: "", partOf: () => undefined });`,
  "private.ts": `export const isPrivate = () => false; export const isMarkedPrivate = () => false; export const rootsIn = () => [document, ...document.querySelectorAll("*").flatMap((one) => one.shadowRoot ?? [])];`,
  "things.ts": `export const pressed = "button"; export const drawn = "canvas"; export const key = "kbd"; export const partAt = () => undefined; export const seenBoxOf = () => ({}); export const thingsIn = () => ({});`,
};

export function fakePage(address = "http://localhost/") {
  registerHooks({
    load(url, context, next) {
      const [, name = ""] = /browser\/surface\/([\w-]+\.ts)$/.exec(url) ?? [];
      const source = stubs[name];
      return source === undefined
        ? next(url, context)
        : { format: "module", source, shortCircuit: true };
    },
  });
  const elements: Element[] = [];
  const heard = new Map<string, ((event: unknown) => void)[]>();
  Object.assign(globalThis, {
    Element,
    HTMLElement: Element,
    HTMLSelectElement: {
      [Symbol.hasInstance]: (one: Element): boolean => one.localName === "select",
    },
    HTMLLabelElement: class {},
    HTMLVideoElement: class {},
    ShadowRoot,
    CSS: { escape: (text: string) => text },
    location: { href: address },
    document: { querySelectorAll: () => elements },
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      heard.set(type, [...(heard.get(type) ?? []), listener]);
    },
    getSelection: () => null,
  });
  return {
    elements,
    fire(type: string, path: readonly Element[], more: Record<string, unknown> = {}): void {
      const event = {
        target: path.at(-1),
        composedPath: () => path,
        isTrusted: true,
        getModifierState: () => false,
        ...more,
      };
      for (const listener of heard.get(type) ?? []) {
        listener(event);
      }
    },
  };
}
