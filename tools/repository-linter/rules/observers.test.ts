import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";

import { Report } from "../report.ts";
import { house } from "../repository.ts";
import { Selection } from "../selection.ts";
import { readSettings } from "../settings.ts";
import { put } from "../try-rules.ts";
import { checkObservers } from "./observers.ts";

const path = "libraries/sample/browser/watch.ts";

function problemsIn(t: TestContext, code: string): number {
  const root = mkdtempSync(join(tmpdir(), "observers-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  put(root, path, code);
  const report = new Report();
  const settings = readSettings(house);
  checkObservers({ root, files: [path], selection: Selection.everything, settings }, report);
  return report.problems.length;
}

test("an observer that nothing disconnects is refused", (t) => {
  assert.equal(problemsIn(t, "new ResizeObserver(look).observe(node);"), 1);
  assert.equal(problemsIn(t, "const seen = new MutationObserver(look);"), 1);
  assert.equal(
    problemsIn(
      t,
      "const a = new ResizeObserver(f); const b = new ResizeObserver(f); a.disconnect();",
    ),
    1,
    "one teardown does not cover another observer",
  );
});

test("an observer with its teardown passes", (t) => {
  assert.equal(
    problemsIn(
      t,
      "const seen = new ResizeObserver(look); export const end = () => seen.disconnect();",
    ),
    0,
  );
  assert.equal(
    problemsIn(t, "let seen; seen = new IntersectionObserver(look); seen?.disconnect();"),
    0,
  );
});

test("a function may disconnect an observer that is declared after it", (t) => {
  const code = `
    const end = () => seen.disconnect();
    const seen = new ResizeObserver(look);
  `;
  assert.equal(problemsIn(t, code), 0);
});

test("a private observer belongs to the class that declares it", (t) => {
  const good = `class Panel {
    #watch = new ResizeObserver(look);
    dispose() { this.#watch.disconnect(); }
  }`;
  assert.equal(problemsIn(t, good), 0);
  assert.equal(problemsIn(t, `${good} class Other { #watch = new ResizeObserver(look); }`), 1);
  assert.equal(problemsIn(t, `${good} const watch = new MutationObserver(look);`), 1);
});

test("a teardown in a sibling function cannot release a local observer", (t) => {
  const code = `
    function first() { const seen = new ResizeObserver(look); return () => seen.disconnect(); }
    function second() { const seen = new IntersectionObserver(look); }
  `;
  assert.equal(problemsIn(t, code), 1);
});

test("a destructured parameter shadows a closed-over observer", (t) => {
  const code = `
    const seen = new ResizeObserver(look);
    function stop({ watch: seen }) { seen.disconnect(); }
  `;
  assert.equal(problemsIn(t, code), 1);
});

test("a private field is distinct from a public field with the same spelling", (t) => {
  const code = `
    class Panel {
      #watch = new ResizeObserver(look);
      watch = new ResizeObserver(look);
      dispose() { this.watch.disconnect(); }
    }
  `;
  assert.equal(problemsIn(t, code), 1);
});

test("a block may shadow the observer that a closure sees", (t) => {
  const code = `
    let seen;
    function dispose() { seen?.disconnect(); }
    if (ready) { seen = new MutationObserver(look); }
    { const seen = new ResizeObserver(look); }
  `;
  assert.equal(problemsIn(t, code), 1);
});

test("a shadowing parameter cannot disconnect an outer observer", (t) => {
  const code = `
    const seen = new ResizeObserver(look);
    function stop(seen) { seen.disconnect(); }
  `;
  assert.equal(problemsIn(t, code), 1);
});
