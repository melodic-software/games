import assert from "node:assert/strict";
import { test } from "node:test";

import { kindOf } from "./comment-kind.ts";
import type { Comment } from "./generated/feedback-log.ts";
import { commentAtPlace, markedPlaceOf } from "./marked-place.ts";
import { storageOfPage } from "./storage-of-page.ts";
import { textOf, withText } from "./text.ts";

const ship = { name: "Ship", anchor: { at: [1, 2] } };
const on = (text: string, kind?: string): Comment =>
  commentAtPlace("http://localhost/", ship, { text, ...(kind !== undefined && { kind }) });

function pageWith(...earlier: readonly Comment[]) {
  const kept: (readonly Comment[])[] = [];
  const opening = storageOfPage({ read: () => earlier, keep: (all) => void kept.push(all) });
  return { opening, kept, words: () => kept.at(-1)?.map(textOf) };
}

test("a comment that the page kept says the same again", () => {
  const comment = on("Larger", "change");
  assert.deepEqual(
    [textOf(comment), kindOf(comment), markedPlaceOf(comment)],
    ["Larger", "change", ship],
  );
  assert.deepEqual(
    markedPlaceOf(commentAtPlace("http://localhost/", { name: "Ship" }, { text: "" })),
    { name: "Ship" },
  );
});

test("the page gets all comments after each change, and none before the first", async () => {
  const [earlier, next] = [on("Larger"), on("Dark")];
  const { opening, kept, words } = pageWith(earlier);
  const storage = await opening;
  assert.deepEqual(kept, []);
  assert.deepEqual((await storage.load()).drafts, [earlier]);
  await storage.keep(next);
  assert.deepEqual(words(), ["Larger", "Dark"]);
  await storage.keep(withText(next, "Darker"));
  assert.deepEqual(words(), ["Larger", "Darker"]);
  await storage.drop(earlier.id);
  assert.deepEqual(words(), ["Darker"]);
});
