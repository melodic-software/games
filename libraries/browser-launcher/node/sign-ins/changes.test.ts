import assert from "node:assert/strict";
import test from "node:test";

import { withChanges } from "./changes.ts";
import type { Snapshot } from "./snapshots.ts";

const site = "https://a.test";
const cookie = (name: string, value: string, path = "/") => ({
  name,
  value,
  path,
  domain: "a.test",
  expires: -1,
  httpOnly: true,
  secure: true,
  sameSite: "Lax" as const,
});
const storage = (items: Record<string, string>, databases: readonly string[] = []): Snapshot => {
  const localStorage = Object.entries(items).map(([name, value]) => ({ name, value }));
  const indexedDB = databases.map((name) => ({ name }));
  return { cookies: [], origins: [{ origin: site, localStorage, indexedDB } as never] };
};
const cookies = (...all: ReturnType<typeof cookie>[]): Snapshot => ({ cookies: all, origins: [] });

test("only what changed in a window reaches the kept cookies", () => {
  const kept = cookies(cookie("user", "someone"), cookie("visit", "1"), cookie("old", "1"));
  const before = cookies(cookie("user", "nobody"), cookie("visit", "1"), cookie("old", "1"));
  const now = cookies(
    cookie("user", "nobody"),
    cookie("visit", "2"),
    cookie("visit", "3", "/shop"),
  );
  assert.deepEqual(
    withChanges(kept, before, now),
    cookies(cookie("user", "someone"), cookie("visit", "2"), cookie("visit", "3", "/shop")),
  );
});

test("only what changed in a window reaches the kept storage", () => {
  const kept = storage({ token: "someone", visits: "1" }, ["auth"]);
  const before = storage({ visits: "1" });
  assert.deepEqual(
    withChanges(kept, before, storage({ visits: "2" })),
    storage({ token: "someone", visits: "2" }, ["auth"]),
  );
  assert.deepEqual(withChanges(kept, kept, storage({}, [])), storage({}, []));
});

test("without a change the kept snapshot is the same, in the same order", () => {
  const kept = storage({ b: "1", a: "1" }, ["auth"]);
  const now = storage({ a: "1", b: "1" }, ["auth"]);
  assert.equal(JSON.stringify(withChanges(kept, now, now)), JSON.stringify(kept));
  assert.equal(JSON.stringify(withChanges(kept, kept, now)), JSON.stringify(kept));
});
