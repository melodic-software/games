import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { address, chromium, withChromium } from "./fixtures/try-page.ts";
import type { PageSteps } from "./generated/page-steps.ts";
import { performStep, refuseRepeatedNames } from "./steps.ts";

const { steps }: PageSteps = JSON.parse(
  readFileSync(join(import.meta.dirname, "../schemas/examples/page-steps.example.json"), "utf8"),
);

test("each step of the example does what it says", withChromium, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const browser = await chromium.open(cleanUp);
  const page = await browser.newPage({ viewport: { width: 1000, height: 500 } });
  await page.goto(`${address}/playground.html`);
  const saved: string[] = [];
  for (const step of steps) {
    await performStep(page, step, async (name) => {
      saved.push(name);
    });
  }

  const received = await page.evaluate(
    () => (window as unknown as { received: Record<string, unknown>[] }).received,
  );
  const howLong = (key: string) =>
    received.find((event) => event["key"] === key)?.["milliseconds"] as number;
  assert.deepEqual(received[0], { clicked: "play" });
  assert.ok(howLong("ArrowRight") >= 790);
  assert.ok(howLong("Space") >= 70, "A game that checks keys once a frame would miss this tap");
  assert.deepEqual(
    received.slice(-5).map((event) => event["key"]),
    ["KeyH", "KeyE", "KeyL", "KeyL", "KeyO"],
  );
  const drag = received.find((event) => "draggedFrom" in event);
  assert.deepEqual(
    [drag?.["draggedFrom"], drag?.["draggedTo"]],
    [
      [200, 250],
      [800, 250],
    ],
  );
  assert.deepEqual(saved, ["after-jump", "after-drag"]);
});

test("two pictures of the same name are refused, because the second would replace the first", () => {
  assert.throws(() => refuseRepeatedNames([{ picture: "menu" }, { picture: "menu" }]), {
    message: /two pictures called "menu"/,
    exitCode: 2,
  });
});
