import assert from "node:assert/strict";
import test from "node:test";

import { softEnd } from "./scroll-fade.ts";

test("a faded list stops observing changes and hearing scrolls after teardown", (t) => {
  const live = new Set<Watcher>();
  class Watcher {
    observe(): void {
      live.add(this);
    }
    disconnect(): void {
      live.delete(this);
    }
  }
  Object.assign(globalThis, { ResizeObserver: Watcher, MutationObserver: Watcher });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "ResizeObserver");
    Reflect.deleteProperty(globalThis, "MutationObserver");
  });
  const toggle = t.mock.fn();
  const list = Object.assign(new EventTarget(), {
    clientHeight: 40,
    scrollHeight: 100,
    scrollTop: 0,
    toggleAttribute: toggle,
  });
  const dispose = softEnd(list as unknown as HTMLElement);
  list.dispatchEvent(new Event("scroll"));
  assert.deepEqual(toggle.mock.calls[0]?.arguments, ["data-more", true]);
  assert.equal(live.size, 2);
  dispose();
  assert.equal(live.size, 0);
  list.dispatchEvent(new Event("scroll"));
  assert.equal(toggle.mock.callCount(), 1);
});
