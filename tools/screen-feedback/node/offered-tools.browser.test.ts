import assert from "node:assert/strict";
import { test } from "node:test";

import { asked, request } from "./fixtures/asked.ts";
import { inBrowser, type Stage } from "./fixtures/callouts.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const toolsOf = ({ person }: Pick<Stage, "person">): Promise<string> =>
  person.look((root) =>
    [...root.querySelectorAll<HTMLElement>("[data-tool]")]
      .filter((key) => key.checkVisibility())
      .map(({ dataset }) => dataset.tool)
      .join(" "),
  );

test("a request puts its tools first, and all others stay in reach", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const stage = await asked(cleanUp, "approve", { "steps[0].target.selector": "#row-1" });
  const { person, page, ask } = stage;
  const usual = await toolsOf(stage);
  const limited = request("choose", { id: "limited", tools: ["ellipse", "point"] });
  await ask({ word: "request", request: limited });
  assert.equal(await valueAtLast(() => toolsOf(stage), "ellipse point"), "ellipse point");

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await person.pressSlowly("All tools");
  const all = await toolsOf(stage);
  assert.ok(all.startsWith("ellipse point "));
  assert.deepEqual(all.split(" ").toSorted(), usual.split(" ").toSorted());

  await person.goToKey("Pen");
  await person.pressSlowly("All tools");
  assert.equal(await toolsOf(stage), "ellipse point");
  assert.equal(await person.focused(), "All tools");

  await ask({ word: "withdraw", request: "limited" });
  assert.equal(await valueAtLast(() => toolsOf(stage), usual), usual);
  await person.seesNoKey("All tools");
});
