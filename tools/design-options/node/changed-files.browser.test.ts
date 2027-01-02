import assert from "node:assert/strict";
import { after, test } from "node:test";

import { copyWithTool } from "@melodic-software/local-web-server/working-copy.ts";
import { personAt } from "@melodic-software/screen-feedback/fixtures/person.ts";

import { inBrowser, openPage } from "./fixtures/open-round.ts";
import { smallRound } from "./fixtures/small-round.ts";
import { freePort, openPracticeRound } from "./fixtures/temporary-round.ts";

const cleanUp = new AsyncDisposableStack();
after(() => cleanUp.disposeAsync());

test("An open round broke when the files of its program changed.", inBrowser, async (t) => {
  const { roundFile } = openPracticeRound();
  const copy = copyWithTool(cleanUp, "tools/design-options", "tools/screen-feedback");
  const port = String(await freePort());
  const address = await copy.start("open-design-round", "--round", roundFile, "--port", port);
  copy.remove("libraries", "tools");
  const page = await openPage(t, address);
  await page.getByRole("button", { name: "Begin" }).click();
  await page.keyboard.press("2");
  await page.getByRole("heading", { name: "Ripples" }).waitFor();
  assert.equal(await page.title(), smallRound().title);
  await page.mouse.click(400, 300);
  await (await personAt(page)).seesKey("Add");
});
