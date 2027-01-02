import assert from "node:assert/strict";
import { text } from "node:stream/consumers";
import test from "node:test";

import type { Review } from "../core/review.ts";
import { startReview } from "../node/fixtures/started-review.ts";

test("one command serves the page and says where the answers are heard", async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { program, folder, nextEvent } = startReview(cleanUp, { port: 4661 });
  const opened = await nextEvent();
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
  assert.equal((await nextEvent()).name, "review.closed");
});

test("words for a picture that is not there end the command before a page opens", async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { program, ended } = startReview(cleanUp, { port: 4662, changes: [{ picture: "dor" }] });
  const [errors, [code]] = await Promise.all([text(program.stderr), ended]);
  assert.match(errors, /Neither folder has a picture dor\./);
  assert.equal(code, 2);
});
