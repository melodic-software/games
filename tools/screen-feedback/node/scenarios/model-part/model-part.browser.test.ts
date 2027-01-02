import assert from "node:assert/strict";
import { test } from "node:test";

import { personAt } from "../../fixtures/person.ts";
import { onScreen, replaceModel, showModel, startModel } from "../../fixtures/turning-model.ts";
import { commentAt, inBrowser, isMarkAt, openScenario, valueAtLast } from "../scenarios.ts";

const spot = [0.6, 0.3, 1] as const;

test(
  "a mark on a part of a model holds after turning, reloading and opening again",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask, open } = await openScenario(cleanUp, "/page");
    await startModel(page);
    await commentAt({ page, person }, await onScreen(page, spot), "Too dark");
    const { comment } = await ask({ word: "comments", comment: "c1" });
    assert.match(comment.about, /Left door/);

    await showModel(page, { degrees: -35 });
    await valueAtLast(async () => isMarkAt(person, await onScreen(page, spot)), true);
    await page.reload();
    await startModel(page);
    const afterReload = await personAt(page);
    await valueAtLast(async () => isMarkAt(afterReload, await onScreen(page, spot)), true);
    await page.close();
    const again = await open("/page");
    await startModel(again);
    const later = await personAt(again);
    await valueAtLast(async () => isMarkAt(later, await onScreen(again, spot)), true);

    await replaceModel(again, 2, "Left door");
    await later.sees("Its place is");
  },
);
