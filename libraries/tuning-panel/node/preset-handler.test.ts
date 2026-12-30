import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { serveLocally } from "@melodic-software/local-web-server";
import { kites as values } from "@melodic-software/tuning-values/fixture-values.ts";

import { keepSets } from "./preset-handler.ts";

test("a set is kept as a file, and a name can never be a path", async (context) => {
  const folder = await mkdtemp(join(tmpdir(), "sets-"));
  context.after(() => rm(folder, { recursive: true }));
  await using server = await serveLocally({ port: 0, answers: keepSets(folder) });
  const { origin } = new URL(server.address);
  const ask = (path: string, sent?: unknown) =>
    fetch(
      origin + path,
      sent === undefined
        ? {}
        : {
            method: "POST",
            headers: { origin, "content-type": "application/json" },
            body: JSON.stringify(sent),
          },
    );

  assert.deepEqual(await (await ask("/sets/lamp")).json(), []);
  const low = { name: "Low light", values };
  assert.deepEqual(await (await ask("/sets/lamp", low)).json(), [low]);
  assert.deepEqual(await (await ask("/sets/lamp")).json(), [low]);
  assert.deepEqual(await (await ask("/sets/kite")).json(), [], "each subject has its own");

  assert.equal((await ask("/sets/lamp", { name: "a/secret", values })).status, 400);
  assert.equal((await ask("/sets/..%2F..%2Fetc")).status, 404);
  assert.equal((await ask("/sets/", low)).status, 400);
  for (const sent of [null, {}, { values }, { name: "Low light" }, { ...low, values: { a: 1 } }]) {
    const refused = await ask("/sets/lamp", sent);
    assert.equal(refused.status, 400);
    assert.equal(await refused.text(), "This is no set of values.");
  }
  assert.deepEqual(await readdir(folder), ["lamp"]);
  assert.deepEqual(await readdir(join(folder, "lamp")), ["Low light.json"]);
});
