import assert from "node:assert/strict";
import test from "node:test";

import { hashOf } from "../core/review.ts";
import { pairIn, pictureIn } from "./place.ts";

test("the address of a picture leads back to it, whatever its name is", () => {
  const names = ["door", "garden/gate 100%"];
  assert.deepEqual(
    names.map((name) => pictureIn(hashOf(name))),
    names,
  );
  assert.equal(pictureIn(""), undefined);
});

test("the first wanted colors that exist are shown, or the first that there are", () => {
  const [light, dark] = [{ scheme: "light" }, { scheme: "dark" }] as const;
  const change = { picture: "lamp", title: "lamp", words: "", pairs: [light, dark] };
  assert.equal(pairIn(change, undefined, "forced", "dark"), dark);
  assert.equal(pairIn(change, "forced"), light);
});
