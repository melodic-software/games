import assert from "node:assert/strict";
import { test } from "node:test";

import { placesOf, withTalk } from "./talk.ts";

const page = "http://127.0.0.1:4450/";

test("A game that compiled for seconds froze the page beside it.", () => {
  assert.deepEqual(placesOf("http://127.0.0.1:4451/?look=2", page), [
    "http://localhost:4451/?look=2",
    "http://127.0.0.1:4451/?look=2",
  ]);
  assert.deepEqual(placesOf("http://games.example/", page), ["http://games.example/"]);
});

test("The game is told who asks, and its own address stays as it is", () => {
  const address = new URL(withTalk("http://localhost:4451/?look=2", page));
  assert.equal(address.searchParams.get("look"), "2");
  assert.equal(address.searchParams.get("look-round"), `${page}in-game.ts`);
});
