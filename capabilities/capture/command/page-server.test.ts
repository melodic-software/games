import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import type { Given } from "./capture.ts";
import {
  newRepository,
  scratch,
  toolbox,
  tryPage,
  waitUntil,
  withChromium,
} from "./fixtures/try-page.ts";

function newTemporaryFolder(name: string): string {
  const folder = join(scratch, name);
  mkdirSync(folder);
  return folder;
}
const temporary = newTemporaryFolder("servers");
process.env["TMPDIR"] = temporary;

const url = "http://localhost:{port}/";
const program = join(import.meta.dirname, "fixtures/visit-counter.ts");
const serveWith = (fault = ""): string =>
  `"${process.execPath}" "${program}" --port {port} --data "{data}" --fault "${fault}"`;
const twoSizes = "640x480,800x600";

const tryServer = (serve: string, different: Partial<Given> = {}) =>
  tryPage("", { url, serve, ...different });

const findServers = (folder: string): string[] =>
  spawnSync("pgrep", ["-f", `${folder}/capture-data-`], { encoding: "utf8" })
    .stdout.split("\n")
    .filter(Boolean);

describe("a page that brings its own server", { concurrency: true, ...withChromium }, () => {
  test("with {data}, each size gets a server of its own, with nothing saved yet", async () => {
    const { errors, pictures } = await tryServer(serveWith(), { size: `${twoSizes},320x240` });
    assert.deepEqual(errors, []);
    assert.equal(pictures.length, 3);
  });

  test("without {data}, one server gets the visits of all sizes", async () => {
    const serve = serveWith().replace("{data}", newTemporaryFolder("saved-by-one-server"));
    const { errors, pictures } = await tryServer(serve, { size: twoSizes });
    assert.equal(pictures.length, 2);
    assert.equal(errors.length, 1, "a second server would bring one more visit");
    assert.match(errors[0] ?? "", /^2 came before/);
  });

  for (const [fault, patience, reason] of [
    ["ends early", 10, /ended with exit code 1 before it answered.*no map/s],
    ["never answers", 3, /did not answer at \S+{port}\/ within 3 .*Still drawing/s],
    ["ends halfway", 10, /ended with exit code 7 during the capture.*The map is gone/s],
    ["page breaks", 10, /^1 came before at http:\/\/localhost:\{port\}\//],
  ] as const) {
    test(`a server whose fault is "${fault}" is told once, with its own words`, async () => {
      const { errors } = await tryServer(serveWith(fault), { size: twoSizes, patience });
      assert.equal(errors.length, 1);
      assert.match(errors[0] ?? "", reason);
    });
  }

  test("a server that ends as planned is no error", async () => {
    const { errors } = await tryServer(serveWith("ends as planned"));
    assert.deepEqual(errors, []);
  });

  test("a server may start others", async () => {
    const serve = `sh -c '${serveWith("never answers")}' & sh -c '${serveWith()}'`;
    const { errors } = await tryServer(serve);
    assert.deepEqual(errors, []);
  });

  for (const signal of ["SIGTERM", "SIGKILL"] as const) {
    test(`a capture that gets ${signal} takes the server with it`, async () => {
      const own = newTemporaryFolder(signal);
      const words = ["--root", newRepository(), "capture", "--url", url, "--serve", serveWith()];
      const child = spawn(
        process.execPath,
        [toolbox, ...words, "--folder", join(own, "pictures"), "--wait", "60000"],
        { stdio: "ignore", env: { ...process.env, TMPDIR: own } },
      );
      const ended = once(child, "close");
      await waitUntil(() => findServers(own).length > 0);
      child.kill(signal);
      await ended;
      await waitUntil(() => findServers(own).length === 0);
    });
  }
});

test("none of these servers is left, and nothing that they saved", withChromium, () => {
  assert.deepEqual(findServers(temporary), []);
  assert.deepEqual(
    readdirSync(temporary).filter((name) => name.startsWith("capture-data-")),
    [],
  );
});

test("an address and a command that do not fit together are refused", async () => {
  for (const different of [
    { serve: "node serve.ts", url },
    { serve: "node serve.ts {port}", url: "http://localhost:5173" },
    { url },
  ]) {
    await assert.rejects(tryPage("", different), { message: /\{port\}/, exitCode: 2 });
  }
});
