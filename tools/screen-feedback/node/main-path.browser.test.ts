import assert from "node:assert/strict";
import test from "node:test";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";

const inTime = { timeout: 60_000 };

test("what a person says about a button is answered beside it", inTime, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, run } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  const heard = run(["listen"]);
  await person.sees("Agent listens");

  await person.press("Point");
  const save = await page.locator("#save").boundingBox();
  await person.mark((save?.x ?? 0) + 10, (save?.y ?? 0) + 10);
  await person.write("Make it wider");
  await person.press("Send now");

  const { answer } = await heard;
  const [batch] = answer.batches;
  assert.partialDeepStrictEqual(batch.comments[0], {
    number: 1,
    words: "Make it wider",
    about: '#save, "[Save]"',
  });
  await run(["ack", batch.id]);
  await person.sees("Read");
  assert.equal((await run(["answer", "1", "done", "It has 40 pixels more"])).exitCode, 0);
  await person.sees("It has 40 pixels more");
  assert.deepEqual(await page.evaluate(() => Reflect.get(globalThis, "heard")), []);
});
