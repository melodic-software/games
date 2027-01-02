import type { Page } from "playwright-core";

import { openLoop } from "./fixtures/loop.ts";
import { type Any, here, say } from "./fixtures/measuring.ts";
import { newProfile } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { seePicture } from "./fixtures/picture.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

const watchGaps = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const state = { longest: 0, last: performance.now(), frames: 0 };
    Object.assign(globalThis, { gaps: state });
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      const now = performance.now();
      state.longest = Math.max(state.longest, now - state.last);
      state.last = now;
      setTimeout(() => port2.postMessage(0), 0);
    };
    port2.postMessage(0);
    const frame = () => {
      state.frames += 1;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
const reset = (page: Page) =>
  page.evaluate(() =>
    Object.assign((globalThis as Any).gaps, { longest: 0, last: performance.now() }),
  );
const longest = (page: Page): Promise<number> =>
  page.evaluate(() => Math.round((globalThis as Any).gaps.longest));

const fillings: Record<string, (page: Page) => Promise<unknown>> = {
  "small page": async () => undefined,
  "1000 elements": (page) =>
    page.evaluate(() => {
      document.body.innerHTML = Array.from(
        { length: 250 },
        (_, i) =>
          '<div style="border:1px solid;border-radius:4px"><b>Row ' +
          i +
          "</b> <span>Some words</span> <i>more</i></div>",
      ).join("");
    }),
  "5000 elements": (page) =>
    page.evaluate(() => {
      document.body.innerHTML = Array.from(
        { length: 1250 },
        (_, i) =>
          '<div style="border:1px solid;border-radius:4px"><b>Row ' +
          i +
          "</b> <span>Some words</span> <i>more</i></div>",
      ).join("");
    }),
  canvas: (page) =>
    page.evaluate(() => {
      const canvas = Object.assign(document.createElement("canvas"), {
        width: innerWidth,
        height: innerHeight,
      });
      canvas.style.cssText = "position:fixed;inset:0";
      document.body.replaceChildren(canvas);
      const pen = canvas.getContext("2d") as CanvasRenderingContext2D;
      for (let i = 0; i < 3000; i += 1) {
        pen.fillStyle = `hsl(${i % 360} 70% 50%)`;
        pen.fillRect((i * 97) % innerWidth, (i * 61) % innerHeight, 40, 30);
      }
    }),
};
const ownPicture = (page: Page): Promise<unknown> =>
  page.evaluate(() => {
    const canvas = document.querySelector("canvas") as HTMLCanvasElement;
    Object.assign(globalThis, {
      screenFeedback: { screenshot: () => new Promise((done) => canvas.toBlob(done)) },
    });
  });
async function pictureCosts(
  page: Page,
  person: Person,
  name: string,
  ask: (r: Any) => Promise<Any>,
): Promise<void> {
  await watchGaps(page);
  await page.waitForTimeout(1500);
  await reset(page);
  await page.waitForTimeout(1500);
  const idle = await longest(page);
  const gaps: number[] = [];
  const times: number[] = [];
  for (let round = 0; round < 5; round += 1) {
    await person.press("Point");
    await person.mayMark();
    await page.mouse.move(300, 300 + 10 * round);
    await page.waitForTimeout(200);
    await reset(page);
    const start = performance.now();
    await page.mouse.click(300, 300 + 10 * round);
    await person.sees("Add");
    await person.write("x");
    await page.keyboard.press("Control+Enter");
    await person.sees("Sent");
    await person.seesNoLonger("Sending", 15_000);
    times.push(Math.round(performance.now() - start));
    gaps.push(await longest(page));
  }
  const { comment } = await ask({ word: "comments", comment: "c1" });
  say(`picture ${name}`, {
    idle,
    gaps,
    times,
    shots: comment.screenshots?.map((one: Any) =>
      Object.keys(one).filter((key) => /arked|no/.test(key)),
    ),
  });
}

for (const size of [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
]) {
  for (const [name, fill] of Object.entries(fillings)) {
    here(`served picture ${name}${size.width}`, async (cleanUp) => {
      const { url, ask } = await serveWithTool(cleanUp);
      const page = await (await newProfile("chromium", cleanUp, { viewport: size })).newPage();
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await fill(page);
      await pictureCosts(page, person, `html2canvas, ${name}, ${size.width}`, ask);
      if (name === "canvas") {
        const again = await serveWithTool(cleanUp);
        const other = await (await newProfile("chromium", cleanUp, { viewport: size })).newPage();
        await other.goto(`${again.url}page`);
        const second = await personAt(other);
        await fill(other);
        await ownPicture(other);
        await pictureCosts(
          other,
          second,
          `screenshot() of the page, canvas, ${size.width}`,
          again.ask,
        );
      }
    });
    here(`driven picture ${name}${size.width}`, async (cleanUp) => {
      const { open, ask } = await openLoop(cleanUp);
      const page = await open("/page");
      await page.setViewportSize(size);
      const person = await personAt(page);
      await fill(page);
      await pictureCosts(page, person, `open command, ${name}, ${size.width}`, ask);
    });
  }
}
for (const way of ["html2canvas", "screenshot() of the page"]) {
  here(`slow device ${way}`, async (cleanUp) => {
    const { url, ask } = await serveWithTool(cleanUp);
    const page = await (
      await newProfile("chromium", cleanUp, { viewport: { width: 1280, height: 720 } })
    ).newPage();
    await page.goto(`${url}page`);
    const person = await personAt(page);
    await fillings.canvas?.(page);
    if (way !== "html2canvas") {
      await ownPicture(page);
    }
    await (await page.context().newCDPSession(page)).send("Emulation.setCPUThrottlingRate", {
      rate: 4,
    });
    await pictureCosts(page, person, `${way}, canvas, 4 times slower`, ask);
  });
}

here("slow device with many elements", async (cleanUp) => {
  const { url, ask } = await serveWithTool(cleanUp);
  const page = await (
    await newProfile("chromium", cleanUp, { viewport: { width: 1280, height: 720 } })
  ).newPage();
  await page.goto(`${url}page`);
  const person = await personAt(page);
  await fillings["1000 elements"]?.(page);
  await (await page.context().newCDPSession(page)).send("Emulation.setCPUThrottlingRate", {
    rate: 4,
  });
  await pictureCosts(page, person, "html2canvas, 1000 elements, 4 times slower", ask);
});
const drawWorld = (page: Page, isGiven: boolean): Promise<unknown> =>
  page.evaluate((gives) => {
    const canvas = Object.assign(document.createElement("canvas"), {
      width: innerWidth,
      height: innerHeight,
    });
    canvas.style.cssText = "position:fixed;inset:0";
    document.body.replaceChildren(canvas);
    const gl = canvas.getContext("webgl2") as WebGL2RenderingContext;
    const draw = () => {
      gl.clearColor(0, 1, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    };
    const turn = () => {
      draw();
      requestAnimationFrame(turn);
    };
    turn();
    if (gives) {
      Object.assign(globalThis, {
        screenFeedback: {
          screenshot: () => {
            draw();
            return new Promise((done) => canvas.toBlob(done));
          },
        },
      });
    }
  }, isGiven);
for (const way of ["html2canvas", "screenshot() of the page", "open command"]) {
  here(`webgl ${way}`, async (cleanUp) => {
    let page: Page;
    let ask: (request: Any) => Promise<Any>;
    if (way === "open command") {
      const loop = await openLoop(cleanUp);
      page = await loop.open("/page");
      ask = loop.ask as Any;
    } else {
      const served = await serveWithTool(cleanUp);
      page = await (await newProfile("chromium", cleanUp)).newPage();
      await page.goto(`${served.url}page`);
      ask = served.ask as Any;
    }
    const person = await personAt(page);
    await drawWorld(page, way === "screenshot() of the page");
    await pictureCosts(page, person, `${way}, webgl`, ask);
    const { comment } = await ask({ word: "comments", comment: "c1" });
    const browser = page.context().browser();
    const seen = browser && (await seePicture(browser, comment.screenshots[0].unmarked));
    say(`webgl ${way}`, {
      size: [seen?.width, seen?.height],
      green: seen && seen.count("#00ff00") / (seen.width * seen.height),
    });
  });
}
