import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { Page } from "playwright-core";

import type { Comment } from "#core/generated/feedback-log.ts";

import { bundle } from "../../bundle.ts";
import { servePages } from "../../fixtures/pages.ts";
import { personAt } from "../../fixtures/person.ts";
import { commentAt, inBrowser, openScenario, pageIn, valueAtLast } from "../scenarios.ts";

interface Round {
  readonly tick: number;
  readonly sum: number;
  readonly sums: Readonly<Record<number, number>>;
  readonly longestStop: number;
  readonly heard: readonly string[];
  readonly comment?: Comment;
}
const longestStopAllowed = 600;
const roundNow = (page: Page): Promise<Round> =>
  page.evaluate(() => Reflect.get(globalThis, "round") as Round);

const newId = (): string => `urn:uuid:${randomUUID()}`;
const logWith = (item: Comment): string =>
  JSON.stringify({
    format: "feedback-log",
    version: 1,
    events: [
      {
        type: "sent",
        batch: {
          "@context": item["@context"],
          id: newId(),
          type: "AnnotationCollection",
          created: new Date().toISOString(),
          total: 1,
          "sf:version": 1,
          first: { type: "AnnotationPage", id: newId(), startIndex: 0, items: [item] },
        },
      },
    ],
  });

test(
  "a guest's report reaches the agent of the host while the round goes on",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const [site, script] = await Promise.all([
      servePages(cleanUp, { "/round": pageIn(import.meta.dirname) }),
      bundle("../node/scenarios/live-round/fixtures/guest.ts", { isModule: true }),
    ]);
    const { page: host, ask, run, folder } = await openScenario(cleanUp, `${site}/round?host`);
    const guest = await host.context().newPage();
    await guest.goto(`${site}/round`);
    await guest.addScriptTag({ content: script, type: "module" });
    await guest.waitForSelector("[data-screen-feedback]", { state: "attached" });
    const person = await personAt(guest);
    await person.press("Expand");
    await guest.evaluate(() => {
      Object.assign(Reflect.get(globalThis, "round"), { longestStop: 0, heard: [] });
    });
    await commentAt({ page: guest, person }, { x: 340, y: 330 }, "The ship is stuck");
    await valueAtLast(async () => (await roundNow(host)).comment !== undefined, true);

    const [ofHost, ofGuest] = [await roundNow(host), await roundNow(guest)];
    assert.ok(ofGuest.longestStop < longestStopAllowed, `${ofGuest.longestStop} ms`);
    assert.deepEqual(ofGuest.heard, [], "the game hears no key of the tool");
    const common = Math.min(ofHost.tick, ofGuest.tick);
    assert.ok(common > 10);
    assert.equal(ofGuest.sums[common], ofHost.sums[common]);

    const from = join(folder, "from-the-guest");
    mkdirSync(from);
    assert.ok(ofHost.comment);
    writeFileSync(join(from, "feedback-log.json"), logWith(ofHost.comment));
    for (const _time of ["first", "again"]) {
      assert.equal((await run(["import", from])).exitCode, 0);
    }
    const { comments } = await ask({ word: "comments" });
    assert.equal(comments.length, 1);
    const { comment } = await ask({ word: "comments", comment: "c1" });
    assert.match(comment.about, /Ship/);

    const { tick } = JSON.parse(comment.details.pageState.now);
    await guest.evaluate(
      (now) => {
        Reflect.get(globalThis, "screenFeedback").state.restore(now);
      },
      { tick },
    );
    assert.equal((await roundNow(host)).sums[tick], ofHost.sums[tick]);
    await valueAtLast(
      () => guest.evaluate((at) => Reflect.get(globalThis, "round").sums[at], tick),
      ofHost.sums[tick],
    );
  },
);
