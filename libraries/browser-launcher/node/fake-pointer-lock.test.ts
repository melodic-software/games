import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";

import { pretendPointerLock } from "./fake-pointer-lock.ts";

test("the page script handles pointer lock, exit and Escape without native calls", async () => {
  class Element {
    requestPointerLock(): Promise<void> {
      throw new Error("Native pointer lock");
    }
  }
  class Document extends EventTarget {
    declare readonly pointerLockElement: Element | null;
    exitPointerLock(): void {
      throw new Error("Native pointer release");
    }
  }
  const element = new Element();
  const document = new Document();
  const keys = new EventTarget();
  runInNewContext(`(${pretendPointerLock})()`, {
    Element,
    Document,
    document,
    Event,
    queueMicrotask,
    addEventListener: keys.addEventListener.bind(keys),
  });
  assert.equal(document.pointerLockElement, null);
  await element.requestPointerLock();
  assert.equal(document.pointerLockElement, element);
  document.exitPointerLock();
  assert.equal(document.pointerLockElement, null);
  await element.requestPointerLock();
  keys.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
  assert.equal(document.pointerLockElement, null);
});
