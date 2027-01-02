import assert from "node:assert/strict";
import test from "node:test";

import { radioGroup } from "./radio-group.ts";

test("disposing a roomy radio group stops its window resize measurements", (t) => {
  const page = new EventTarget();
  const measure = t.mock.fn(() => []);
  class Part extends EventTarget {
    readonly clientWidth = 100;
    readonly querySelectorAll = measure;
    readonly style = { setProperty: () => undefined };
    readonly classList = { remove: () => undefined, toggle: () => undefined };
    readonly append = () => undefined;
    readonly setAttribute = () => undefined;
    readonly toggleAttribute = () => undefined;
  }
  Object.assign(globalThis, {
    addEventListener: page.addEventListener.bind(page),
    document: { createElement: () => new Part() },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "addEventListener");
    Reflect.deleteProperty(globalThis, "document");
  });
  const choice = radioGroup({
    name: "Color",
    options: [{ value: "blue", words: "Blue" }],
    now: "blue",
    look: "roomy",
    choose: () => undefined,
  });
  assert.equal(measure.mock.callCount(), 1);
  page.dispatchEvent(new Event("resize"));
  assert.equal(measure.mock.callCount(), 2);
  choice.dispose();
  page.dispatchEvent(new Event("resize"));
  assert.equal(measure.mock.callCount(), 2);
});
