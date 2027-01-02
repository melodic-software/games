import assert from "node:assert/strict";
import { test } from "node:test";

import { personAt } from "../../fixtures/person.ts";
import { inBrowser, openScenario } from "../scenarios.ts";
import { numbers, request } from "./fixtures/request.ts";

test("46 recordings are judged with a reload halfway, and arrive in one event", {
  ...inBrowser,
  timeout: 120_000,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, ask, ...opened } = await openScenario(cleanUp, "/page");
  let { person } = opened;
  await ask({ word: "request", request });
  for (const number of numbers) {
    await person.press(`Keep ${number}`);
    await person.press("Next");
    if (number === 23) {
      await page.reload();
      person = await personAt(page);
      await person.seesKey("Keep 24");
    }
  }
  await person.press("Send 46 answers");
  await person.sees("Sent. Thank you.");
  const { batches } = await ask({ word: "listen" });
  assert.equal(batches.length, 1);
  const [{ responses }] = batches;
  assert.equal(responses.length, 1);
  assert.equal(responses[0].request, "recordings-1");
  assert.deepEqual(
    responses[0].answers.map(({ question }: { question: string }) => question),
    numbers.map((number) => `recording-${number}`),
  );
});
