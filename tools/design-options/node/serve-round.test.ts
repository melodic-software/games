import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { openPictureCopies } from "@melodic-software/image-resizing";

import { answerTo, optionsOf } from "../core/answer.ts";
import { openRound, post, sendAnswer } from "./fixtures/fake-page.ts";
import { roundOfPages } from "./fixtures/small-pages.ts";
import { smallRound } from "./fixtures/small-round.ts";
import { freePort, openPracticeRound } from "./fixtures/temporary-round.ts";
import { serveRound } from "./serve-round.ts";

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
  const { plan } = await openRound(home);
  const picture = plan.questions[0]?.options[0]?.shows[0]?.address.slice(1) ?? "";
  assert.deepEqual(
    await Promise.all(["", "main.ts", "core/plan.ts", picture, "in-game.ts"].map(statusOf)),
    [200, 200, 200, 200, 200],
  );
  assert.deepEqual(
    await Promise.all(
      [
        "shows/0",
        "..%2fcommands%2fopen-design-round.ts",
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

test("A picture was shown whole when the copy of its piece could not be made.", async () => {
  const address = "/shows/one";
  const show = {
    file: join(round.folder, "pictures/today.png"),
    kind: "picture",
    piece: { left: 0, top: 0, width: 1, height: 0.5 },
    size: { width: 64, height: 36 },
  } as const;
  const shows = new Map([[address, show]]);
  const unused = () => assert.fail("Only the picture is asked for.");
  for (const copyOf of [async () => undefined, () => Promise.reject(new Error("No room."))]) {
    let told = 0;
    const statusOf = async (isBlind: boolean): Promise<number> => {
      await using server = await serveRound({
        round: {
          isBlind,
          shows,
          notShown: () => {
            told += 1;
          },
          open: unused,
          save: unused,
          close: unused,
        },
        hasPages: false,
        copies: { ...openPictureCopies(round.folder), copyOf },
        game: undefined,
        port: await freePort(),
      });
      assert.equal((await fetch(new URL("/shows/other", server.address))).status, 404);
      return (await fetch(new URL(address, server.address))).status;
    };
    assert.equal(await statusOf(true), 404);
    assert.equal(told, 1, "the round hears of its own file, and not of an unknown address");
    assert.equal(await statusOf(false), 200, "a round with names sends the file");
  }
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
  const homeOfPages = await ofPages.start();
  const { plan } = await openRound(homeOfPages);
  const page = plan.questions[0]?.options[0]?.shows[0]?.address ?? "";
  const address = new URL(page, homeOfPages).href;
  const isHere = async (path: string) =>
    (await fetch(new URL(path.replace("/shows/", "/here/"), homeOfPages))).json();
  assert.deepEqual(
    [await isHere(page), await isHere("/shows/0")],
    [{ isHere: true }, { isHere: false }],
  );
  const inFrame = { headers: { "sec-fetch-dest": "iframe" } };
  const got = await fetch(address, inFrame);
  assert.equal(got.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(got.headers.get("cache-control"), "no-store");
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), noDoctypeNorText);
  rmSync(file);
  assert.equal((await fetch(address, inFrame)).status, 404);
});

test("The terminal said that a finished round with names is not finished when nobody opened it.", async () => {
  const own = openPracticeRound();
  const address = await own.start();
  const { visit, edition } = await openRound(address);
  const answer = { ...answerTo(smallRound(), "owner", null), changedAt: 1, isFinished: true };
  Object.assign(optionsOf(answer)[1] ?? {}, { verdict: "yes" });
  assert.equal((await sendAnswer(address, { visit, edition, knows: [0], answer })).status, 200);
  await own.stop();
  await own.start();
  await own.stop();
  const last = own.events().at(-1);
  assert.equal(last?.text, "Frog Hop, round 1 is closed, finished, 1 of 4 answered.");
});
