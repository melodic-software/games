import assert from "node:assert/strict";
import { test } from "node:test";

import { openRound, post, sendAnswer } from "./fixtures/ask-page.ts";
import { openPracticeRound } from "./fixtures/practice-round.ts";

const round = openPracticeRound();
const home = await round.start();

test("Another site read the answers or wrote some.", async () => {
  const elsewhere = { origin: "http://elsewhere.example" };
  assert.equal((await post(`${home}opening`, {}, elsewhere)).status, 403);
  assert.equal((await post(`${home}answer`, {}, elsewhere)).status, 403);
  assert.equal((await fetch(`${home}opening`)).status, 404, "a link opens nothing");
  assert.equal(round.answer(), undefined);
});

test("What is no answer to this round is refused, with the reason", async () => {
  const { visit } = await openRound(home);
  const response = await sendAnswer(home, { visit, knows: [0] });
  assert.deepEqual(
    [response.status, await response.text()],
    [400, "This is no answer to a round."],
  );
  assert.equal(round.answer(), undefined);
});

test("Only the page, its pictures and the file for the game can be fetched", async () => {
  const statusOf = async (path: string) => (await fetch(`${home}${path}`)).status;
  assert.deepEqual(
    await Promise.all(["", "main.ts", "core/plan.ts", "shows/0", "in-game.ts"].map(statusOf)),
    [200, 200, 200, 200, 200],
  );
  assert.deepEqual(
    await Promise.all(
      [
        "shows/99",
        "..%2fchoose-look.ts",
        "%2e%2e/keep-answers.ts",
        "core/..%2f..%2fkeep-answers.ts",
      ].map(statusOf),
    ),
    [404, 404, 404, 404],
  );
  const forGame = await fetch(`${home}in-game.ts`, { headers: { "sec-fetch-site": "same-site" } });
  assert.deepEqual(
    [forGame.status, forGame.headers.get("access-control-allow-origin")],
    [200, "*"],
  );
});

test("A second page at the same port ended without a reason.", async () => {
  const other = openPracticeRound();
  const { port } = new URL(home);
  await assert.rejects(other.start("--port", port), /runs at port \d+ already/);
});
