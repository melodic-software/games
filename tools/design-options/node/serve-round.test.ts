import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { openRound, post, sendAnswer } from "./fixtures/fake-page.ts";
import { roundOfPages } from "./fixtures/small-pages.ts";
import { openPracticeRound } from "./fixtures/temporary-round.ts";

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
        "..%2fcommands%2fchoose-look.ts",
        "%2e%2e/node/answer-files.ts",
        "core/..%2fnode%2fanswer-files.ts",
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

test("A page was changed on its way to the browser, or its missing file was a fault.", async () => {
  const ofPages = openPracticeRound(roundOfPages());
  const file = join(ofPages.folder, "pages/harbor.html");
  const noDoctypeNorText = Buffer.from("<title>Quay</title><h1>Quay \xe9</h1>\r\n", "latin1");
  ofPages.put(file, noDoctypeNorText);
  ofPages.put(join(ofPages.folder, "pages/other.html"), "");
  const address = `${await ofPages.start()}shows/0`;
  const inFrame = { headers: { "sec-fetch-dest": "iframe" } };
  const got = await fetch(address, inFrame);
  assert.equal(got.headers.get("content-type"), "text/html; charset=utf-8");
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), noDoctypeNorText);
  rmSync(file);
  assert.equal((await fetch(address, inFrame)).status, 404);
});
