import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { text } from "node:stream/consumers";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { searchForWorkspaceRoot } from "vite";

import type { Review } from "../core/review.ts";
import { makeFolders } from "../node/fixtures/two-folders.ts";
import type { PictureCaptions } from "../node/generated/picture-captions.ts";

const toolbox = fileURLToPath(import.meta.resolve("@melodic-software/command-runner/toolbox.ts"));
const repository = searchForWorkspaceRoot(import.meta.dirname);
const example: PictureCaptions = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../schemas/examples/picture-captions.example.json"),
    "utf8",
  ),
);

function start(
  cleanUp: AsyncDisposableStack,
  { changes }: Pick<PictureCaptions, "changes"> = example,
) {
  const { folder, before, after } = makeFolders(cleanUp);
  const captions = join(folder, "captions.json");
  writeFileSync(captions, JSON.stringify({ ...example, changes }));
  const words = ["--before", before, "--after", after, "--captions", captions, "--port", "4661"];
  const program = spawn(
    process.execPath,
    [toolbox, "--root", repository, "review-pictures", ...words, "--json"],
    { cwd: folder, env: { ...process.env, XDG_CONFIG_HOME: join(folder, "config") } },
  );
  cleanUp.defer(() => void program.kill());
  return { program, folder };
}

test("one command serves the page and says where the words of the person are heard", async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { program, folder } = start(cleanUp);
  const lines = createInterface({ input: program.stdout })[Symbol.asyncIterator]();
  const opened = JSON.parse((await lines.next()).value ?? "{}");
  assert.equal(opened.name, "review.opened");
  assert.ok(opened.text.includes(`"screen-feedback listen" in ${folder}`), opened.text);
  const review: Review = await (await fetch(new URL("review", opened.data.address))).json();
  assert.deepEqual(
    [review.title, ...review.changes.map(({ title }) => title)],
    ["Door with a bell", "Front door", "garden/gate", "lamp", "window"],
  );
  const page = await fetch(opened.data.address);
  assert.match(await page.text(), /src="\/screen-feedback\/tool\.js"/);
  program.kill("SIGTERM");
  const closed = JSON.parse((await lines.next()).value ?? "{}");
  assert.equal(closed.name, "review.closed");
});

test("words for a picture that is not there end the command before a page opens", async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { program } = start(cleanUp, { changes: [{ picture: "dor" }] });
  const [errors, [code]] = await Promise.all([text(program.stderr), once(program, "exit")]);
  assert.match(errors, /Neither folder has a picture dor\./);
  assert.equal(code, 2);
});
