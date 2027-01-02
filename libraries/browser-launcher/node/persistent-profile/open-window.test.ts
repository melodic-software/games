import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { Page } from "playwright-core";

import { openPersistentWindow } from "./open-window.ts";
import { keepSessionCookies } from "./session-cookies.ts";

test("A browser that could not be asked for left its files behind.", async () => {
  await using cleanUp = new AsyncDisposableStack();
  let isRemoved = false;
  const profile = {
    folder: "never-made",
    reachBrowser(_words: readonly string[], own: AsyncDisposableStack): never {
      own.defer(() => {
        isRemoved = true;
      });
      throw new Error("No script");
    },
  };
  await assert.rejects(openPersistentWindow(profile, cleanUp), /No script/);
  assert.ok(isRemoved);
});

test("A browser that refused to keep sessions was taken for one that keeps them.", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "sessions-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const warn = t.mock.method(process, "emitWarning", () => undefined);
  const page = { goto: async () => null, evaluate: async () => false } as unknown as Page;
  await keepSessionCookies(page, folder);
  assert.match(String(warn.mock.calls[0]?.arguments[0]), /ends with the browser/);
});
