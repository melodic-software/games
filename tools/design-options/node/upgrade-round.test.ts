import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import type { DesignRound } from "../core/generated/design-round.ts";
import { openRound } from "./fixtures/fake-page.ts";
import { gameProgram, smallRound, withGame } from "./fixtures/small-round.ts";
import { openPracticeRound } from "./fixtures/temporary-round.ts";
import { mistakesIn } from "./round-mistakes.ts";
import { inNewWords } from "./upgrade-round.ts";

const older: DesignRound = JSON.parse(
  readFileSync(
    new URL("../schemas/examples/design-round.older.example.json", import.meta.url),
    "utf8",
  ),
);
const gameOf = (game: object) =>
  inNewWords({
    ...older,
    game: { name: "Frog Hop", address: "http://localhost:{port}/", ...game },
  }).game;

test("A round that was kept from an earlier day could not be opened any more.", async () => {
  const { serve: _serve, ...game } = withGame.game;
  const start = { run: [process.execPath, gameProgram, "{port}"], folder: "." };
  const round = openPracticeRound(smallRound({ game: { ...game, start } }));
  const { plan } = await openRound(await round.start());
  const address = plan.game?.address ?? "";
  let isThere = false;
  for (let tries = 0; tries < 200 && !isThere; tries += 1) {
    isThere = await fetch(address).then(
      ({ ok }) => ok,
      () => false,
    );
    await new Promise((done) => setTimeout(done, 50));
  }
  await round.stop();
  assert.equal(isThere, true, "its game answers");
});

test("the older words for the command mean the same as the new ones", () => {
  const round = inNewWords(older);
  assert.deepEqual(
    [round.game?.serve, round.game?.folder, round.game?.start],
    ["npm start -- --port {port}", older.game?.start?.folder, undefined],
  );
  const others = mistakesIn(round).filter((one) => !one.includes("is not there"));
  assert.deepEqual(others, [], "only the pictures of the example are missing");
  const both = gameOf({ serve: "new {port}", folder: "there", start: { run: ["old"] } });
  assert.deepEqual([both?.serve, both?.folder], ["new {port}", "there"]);
});

test("A word with a blank or a quotation mark in it became two words.", () => {
  const words = ["two words", "it's", "$HOME", "", "--port={port}"];
  const command =
    gameOf({
      start: {
        run: [process.execPath, "-p", "JSON.stringify(process.argv.slice(1))", "--", ...words],
      },
    })?.serve ?? "";
  assert.deepEqual(JSON.parse(execFileSync("sh", ["-c", command], { encoding: "utf8" })), words);
});
