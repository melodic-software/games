import assert from "node:assert/strict";
import test from "node:test";

import { leftByFolder } from "./left-by-folder.ts";

const at = (path: string, line: number, name: string) => ({ path, line, name });
const places = [
  at("libraries/folding/core/fold.ts", 1, "7 beside *"),
  at("games/paper-moon/look/moon.ts", 4, "9 beside +"),
  at("games/paper-moon/look/moon.ts", 9, "3 beside +"),
  at("games/paper-moon/main.ts", 2, "8 beside /"),
  at("games/paper-moonlight/main.ts", 2, "8 beside /"),
];

test("the fullest package stands first, with all that is left in it", () => {
  assert.deepEqual(leftByFolder(places), [
    "3 games/paper-moon",
    "1 games/paper-moonlight",
    "1 libraries/folding",
  ]);
});

test("a folder shows what lies directly in it, and a file shows its places", () => {
  assert.deepEqual(leftByFolder(places, "games/paper-moon"), [
    "2 games/paper-moon/look",
    "1 games/paper-moon/main.ts",
  ]);
  assert.deepEqual(leftByFolder(places, "games/paper-moon/look/moon.ts"), [
    "games/paper-moon/look/moon.ts:4: 9 beside +",
    "games/paper-moon/look/moon.ts:9: 3 beside +",
  ]);
  assert.deepEqual(leftByFolder(places, "games/paper-moon/look/"), [
    "2 games/paper-moon/look/moon.ts",
  ]);
  assert.deepEqual(leftByFolder(places, "games/paper"), []);
});
