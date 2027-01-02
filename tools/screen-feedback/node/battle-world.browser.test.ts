import { bundle } from "./bundle.ts";
import { type Any, attempt, entry, here, say } from "./fixtures/measuring.ts";
import { newProfile } from "./fixtures/ordinary-browsers.ts";
import { servePages } from "./fixtures/pages.ts";
import { personAt } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { startWorld } from "./fixtures/zoomable-world.ts";

for (const way of ["served"]) {
  here(`keys and world ${way}`, async (cleanUp) => {
    const { url, ask } = await serveWithTool(cleanUp);
    const page = await (await newProfile("chromium", cleanUp)).newPage();
    await page.goto(`${url}next`);
    await startWorld(page);
    const person = await personAt(page);
    const keys = ["ArrowLeft", "ArrowUp", "+", "-", "/", "Escape", "w", "p", "l", " "];
    const plainKeys = ["ArrowLeft", "ArrowUp", "+", "-", "/"];
    const use = async (these = keys) => {
      await page.evaluate(() => {
        (globalThis as Any).world.heard.length = 0;
      });
      for (const key of these) {
        await page.keyboard.press(key);
      }
      const byKeys = await page.evaluate(() => [...(globalThis as Any).world.heard]);
      await page.evaluate(() => {
        (globalThis as Any).world.heard.length = 0;
      });
      await page.mouse.move(300, 300);
      await page.mouse.wheel(0, 120);
      await page.mouse.down();
      await page.mouse.move(340, 320, { steps: 4 });
      await page.mouse.up();
      await page.waitForTimeout(100);
      const byPointer = await page.evaluate(() => [...new Set((globalThis as Any).world.heard)]);
      return {
        keys: byKeys
          .filter((one: string) => one.startsWith("key"))
          .map((one: string) => one.slice(4)),
        byPointer,
        focus: await person.focused(),
      };
    };
    say("keys, panel open and not used", await use());
    await person.press("Collapse");
    say("keys, after a press in the panel", await use(plainKeys));
    say("keys, after the pointer was in the page again", await use());
    await person.press("Expand");
    await use(plainKeys);
    const place1 = await page.evaluate(() => {
      const { world } = globalThis as Any;
      world.fly({ x: world.places[7].x, y: world.places[7].y, width: 100 });
      return world.toScreen(world.places[7]);
    });
    await person.press("Point");
    await person.mayMark();
    say(
      "keys, while the tool Point is in hand",
      await attempt(async () => {
        await page.evaluate(() => {
          (globalThis as Any).world.heard.length = 0;
        });
        await page.keyboard.press("w");
        await page.keyboard.press("ArrowLeft");
        await page.mouse.move(400, 300);
        await page.mouse.wheel(0, 120);
        await page.waitForTimeout(100);
        return page.evaluate(() => [...(globalThis as Any).world.heard]);
      }),
    );
    await person.mark(place1.x, place1.y);
    await page.evaluate(() => {
      (globalThis as Any).world.heard.length = 0;
    });
    await person.write("The river is missing w");
    say(
      "keys heard by the page while a comment is written",
      await page.evaluate(() =>
        [...(globalThis as Any).world.heard].filter((one: string) => one.startsWith("key")),
      ),
    );
    await page.keyboard.press("Control+Enter");
    await person.sees("Sent");
    await person.seesNoLonger("Sending", 15_000);
    await page.evaluate(() => {
      (globalThis as Any).world.heard.length = 0;
    });
    for (const key of keys) {
      await page.keyboard.press(key);
    }
    say(
      "keys, right after a comment was sent",
      await page.evaluate(() => [...(globalThis as Any).world.heard]),
    );
    const { comment } = (await ask({ word: "comments", comment: "c1" })) as Any;
    say("world comment", {
      about: comment.about,
      target: comment.target,
      state: comment.details?.pageState,
      shots: comment.screenshots,
    });
    const markAt = () =>
      person.look((root) => {
        const all = [...root.querySelectorAll(".marks .line path")].filter(
          (one) => one.getAttribute("d") !== "" && one.getClientRects().length > 0,
        );
        return all.map((one) => {
          const { x, y, width, height } = one.getBoundingClientRect();
          return [
            Math.round(10 * (x + width / 2)) / 10,
            Math.round(10 * (y + height / 2)) / 10,
            Math.round(width),
            Math.round(height),
          ];
        });
      });
    const wanted = () =>
      page.evaluate(() => {
        const { world } = globalThis as Any;
        return world.toScreen(world.places[7]);
      });
    const flights: unknown[] = [];
    for (const view of [
      { width: 100 },
      { width: 2000 },
      { x: 30, y: 30, width: 5 },
      { x: 500, y: 500, width: 1000 },
    ]) {
      await page.evaluate((next) => (globalThis as Any).world.fly(next), view);
      await page.waitForTimeout(400);
      flights.push({ view, mark: await markAt(), wanted: await wanted() });
    }
    await page.evaluate(() => (globalThis as Any).world.fly({ x: 30, y: 30, width: 5 }));
    await page.waitForTimeout(300);
    await person.press("Show the place of comment 1");
    await page.waitForTimeout(600);
    flights.push({
      view: "after Show the place",
      mark: await markAt(),
      wanted: await wanted(),
      camera: await page.evaluate(() => ({ ...(globalThis as Any).world.camera })),
    });
    say("world flights", flights);

    await page.evaluate(() => {
      const { world } = globalThis as Any;
      world.fly({ x: world.places[7].x, y: world.places[7].y, width: 100 });
    });
    say(
      "world area",
      await attempt(async () => {
        await person.press("Point");
        await person.mayMark();
        await page.mouse.move(500, 250);
        await page.mouse.down();
        await page.mouse.move(700, 400, { steps: 5 });
        await page.mouse.up();
        await person.sees("Add");
        await person.write("This region");
        await page.keyboard.press("Control+Enter");
        await person.seesNoLonger("Sending", 15_000);
        await page.waitForTimeout(500);
        const before = await markAt();
        await page.evaluate(() => (globalThis as Any).world.fly({ width: 400 }));
        await page.waitForTimeout(500);
        const after = await markAt();
        const two = ((await ask({ word: "comments", comment: "c2" })) as Any).comment;
        return { about: two.about, target: two.target, place: two.place, before, after };
      }),
    );
    say(
      "world label",
      await attempt(async () => {
        await page.evaluate(() => {
          const { world } = globalThis as Any;
          world.fly({ x: world.places[1].x, y: world.places[1].y, width: 100 });
        });
        const on = await page.locator("#label").boundingBox();
        await person.press("Point");
        await person.mark((on?.x ?? 0) + 5, (on?.y ?? 0) + 5);
        await person.write("Label");
        await page.keyboard.press("Control+Enter");
        await person.seesNoLonger("Sending", 15_000);
        await page.waitForTimeout(4000);
        const plain = ((await ask({ word: "comments", comment: "c3" })) as Any).comment;
        await page.evaluate(() => {
          (document.querySelector("#label") as HTMLElement).style.pointerEvents = "none";
        });
        await page.mouse.click(30, 600);
        await person.press("Point");
        await person.mark((on?.x ?? 0) + 25, (on?.y ?? 0) + 5);
        await person.write("Label 2");
        await page.keyboard.press("Control+Enter");
        await person.seesNoLonger("Sending", 15_000);
        await page.waitForTimeout(4000);
        const through = ((await ask({ word: "comments", comment: "c4" })) as Any).comment;
        return [plain.about, through.about];
      }),
    );
  });
}

here("cost of marks that follow", async (cleanUp) => {
  const script = await bundle(entry, { isModule: true });
  const site = await servePages(cleanUp);
  const costs: unknown[] = [];
  for (const kept of [undefined, 0, 1, 10, 50, undefined]) {
    const page = await (
      await newProfile("chromium", cleanUp, { viewport: { width: 1280, height: 720 } })
    ).newPage();
    await page.goto(`${site}/next`);
    await startWorld(page, true);
    if (kept !== undefined) {
      await page.evaluate((many) => Object.assign(globalThis, { kept: many }), kept);
      await page.addScriptTag({ content: script, type: "module" });
      await page.waitForSelector("[data-screen-feedback]", { state: "attached" });
    }
    await page.waitForTimeout(2000);
    const driver = await page.context().newCDPSession(page);
    await driver.send("Performance.enable");
    const read = async () =>
      Object.fromEntries(
        (await driver.send("Performance.getMetrics")).metrics.map(({ name, value }) => [
          name,
          value,
        ]),
      ) as Record<string, number>;
    const pins = kept ? (await (await personAt(page)).numbers()).length : 0;
    const before = await read();
    const gaps: number[] = await page.evaluate(
      () =>
        new Promise((done) => {
          const all: number[] = [];
          let last = performance.now();
          const turn = () => {
            const now = performance.now();
            all.push(now - last);
            last = now;
            all.length < 400 ? requestAnimationFrame(turn) : done(all);
          };
          requestAnimationFrame(turn);
        }),
    );
    const after = await read();
    const each = (name: string) =>
      Math.round((1000 * 1000 * ((after[name] ?? 0) - (before[name] ?? 0))) / 400) / 1000;
    const sorted = gaps.toSorted((a, b) => a - b);
    costs.push({
      kept: kept ?? "no tool",
      pins,
      msPerFrame: each("TaskDuration"),
      script: each("ScriptDuration"),
      layout: each("LayoutDuration"),
      style: each("RecalcStyleDuration"),
      median: sorted[200]?.toFixed(1),
      p99: sorted[396]?.toFixed(1),
      worst: sorted[399]?.toFixed(1),
    });
    await page.close();
  }
  say("cost of marks", costs);
});
