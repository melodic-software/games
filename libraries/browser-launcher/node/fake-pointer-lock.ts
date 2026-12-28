import type { Browser } from "playwright-core";

// Why: Playwright sends only the function body to the page, without its module scope.
export function pretendPointerLock(): void {
  let lockedElement: Element | null = null;
  const change = (element: Element | null) => {
    lockedElement = element;
    queueMicrotask(() => document.dispatchEvent(new Event("pointerlockchange")));
  };
  Object.defineProperty(Document.prototype, "pointerLockElement", {
    configurable: true,
    get: () => lockedElement,
  });
  Element.prototype.requestPointerLock = function requestPointerLock() {
    change(this);
    return Promise.resolve();
  };
  const release = () => {
    if (lockedElement) {
      change(null);
    }
  };
  Document.prototype.exitPointerLock = release;
  const releaseOnEscape = ({ key }: KeyboardEvent) => {
    if (key === "Escape") {
      release();
    }
  };
  addEventListener("keydown", releaseOnEscape, { capture: true });
}

const withFreeMouse = new WeakSet<Browser>();

/**
 * Every page of this browser only believes that it locks the mouse, and that Escape ends it. Chrome on
 * Windows confines the real mouse of the whole computer when a page locks it, even without a visible window.
 */
export async function keepRealMouseFree(browser: Browser): Promise<Browser> {
  if (withFreeMouse.has(browser)) {
    return browser;
  }
  withFreeMouse.add(browser);
  const openContext = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    const context = await openContext(options);
    await context.addInitScript(pretendPointerLock);
    return context;
  };
  await Promise.all(browser.contexts().map((context) => context.addInitScript(pretendPointerLock)));
  return browser;
}
