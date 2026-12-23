/**
 * Runs inside the page, before its own code. Chrome on Windows confines the real mouse of the whole
 * computer when a page locks it, even without a visible window. The page is told that it has the lock.
 */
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
  Document.prototype.exitPointerLock = () => {
    if (lockedElement) {
      change(null);
    }
  };
}
