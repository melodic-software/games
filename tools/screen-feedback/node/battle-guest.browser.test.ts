import { mkdirSync, writeFileSync } from "node:fs";

import { bundle } from "./bundle.ts";
import { openLoop } from "./fixtures/loop.ts";
import { type Any, attempt, entry, here, say } from "./fixtures/measuring.ts";
import { newProfile } from "./fixtures/ordinary-browsers.ts";
import { servePages } from "./fixtures/pages.ts";
import { personAt } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { startWorld } from "./fixtures/zoomable-world.ts";

here("a host hands on what a guest says", async (cleanUp) => {
  const site = await servePages(cleanUp);
  const guest = await (await newProfile("chromium", cleanUp)).newPage();
  await guest.goto(`${site}/next`);
  await startWorld(guest);
  await guest.addScriptTag({ content: await bundle(entry, { isModule: true }), type: "module" });
  const person = await personAt(guest);
  await person.press("Point");
  await person.mark(640, 400);
  await person.write("The bridge is missing");
  await guest.keyboard.press("Control+Enter");
  await guest.waitForFunction(() => (globalThis as Any).received.length > 0);
  const item = await guest.evaluate(() => (globalThis as Any).received[0]);
  const host = await openLoop(cleanUp);
  await host.open("/page");
  const from = `${host.folder}/from-guest`;
  mkdirSync(from);
  const batch = {
    "@context": item["@context"],
    id: `urn:uuid:${crypto.randomUUID()}`,
    type: "AnnotationCollection",
    created: new Date().toISOString(),
    total: 1,
    "sf:version": 1,
    first: {
      type: "AnnotationPage",
      id: `urn:uuid:${crypto.randomUUID()}`,
      startIndex: 0,
      items: [item],
    },
  };
  writeFileSync(
    `${from}/feedback-log.json`,
    JSON.stringify({ format: "feedback-log", version: 1, events: [{ type: "sent", batch }] }),
  );
  const waiting = attempt(() => host.run(["listen", "--timeout", "15"]));
  await new Promise((done) => setTimeout(done, 2000));
  const told = await attempt(() => host.run(["import", from]));
  const again = await attempt(() => host.run(["import", from]));
  const heard = await waiting;
  say("guest item", item);
  say("guest", {
    told: typeof told === "string" ? told : told.answer,
    again: typeof again === "string" ? again : again.answer,
    heard: typeof heard === "string" ? heard : heard.answer,
  });
});

here("a region that the page names itself", async (cleanUp) => {
  const { url, ask } = await serveWithTool(cleanUp);
  const page = await (await newProfile("chromium", cleanUp)).newPage();
  await page.goto(`${url}next`);
  await startWorld(page);
  const person = await personAt(page);
  await page.waitForFunction(() => (globalThis as Any).world.feedback);
  const markAt = () =>
    person.look((root) =>
      [...root.querySelectorAll(".marks .line path")]
        .filter((one) => one.getAttribute("d") !== "" && one.getClientRects().length > 0)
        .map((one) => {
          const { x, y, width, height } = one.getBoundingClientRect();
          return [x, y, width, height].map(Math.round);
        }),
    );
  await page.evaluate(() => {
    const { world } = globalThis as Any;
    world.fly({ x: 500, y: 500, width: 100 });
    const place = { x: 490, y: 490, width: 15, height: 10 };
    world.feedback.startComment({ name: "Region", place, box: world.boxOf(place) });
  });
  await person.sees("Add");
  await person.write("This region");
  await page.keyboard.press("Control+Enter");
  await page.waitForTimeout(4000);
  const seen: unknown[] = [await markAt()];
  for (const view of [{ width: 200 }, { x: 520, y: 480, width: 400 }]) {
    await page.evaluate((next) => (globalThis as Any).world.fly(next), view);
    await page.waitForTimeout(500);
    seen.push({
      view,
      marks: await markAt(),
      wanted: await page.evaluate(() =>
        (globalThis as Any).world.boxOf({ x: 490, y: 490, width: 15, height: 10 }),
      ),
    });
  }
  const { comment } = (await ask({ word: "comments", comment: "c1" })) as Any;
  say("region", { about: comment.about, target: comment.target, seen });
});
