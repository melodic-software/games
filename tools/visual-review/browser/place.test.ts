import assert from "node:assert/strict";
import test from "node:test";

import { hashOf, pairIn, placeIn } from "./place.ts";

test("the address of a pair leads back to it, whatever its name is", () => {
  const places = [{ picture: "door" }, { picture: "garden/gate 100%", scheme: "dark" }] as const;
  assert.deepEqual(
    places.map((place) => placeIn(hashOf(place))),
    places,
  );
  assert.deepEqual(placeIn(""), {});
});

test("the first wanted colors that exist are shown, or the first that there are", () => {
  const [light, dark] = [{ scheme: "light" }, { scheme: "dark" }] as const;
  const change = { picture: "lamp", title: "lamp", words: "", pairs: [light, dark] };
  assert.equal(pairIn(change, undefined, "forced", "dark"), dark);
  assert.equal(pairIn(change, "forced"), light);
});
