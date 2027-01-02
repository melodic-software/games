import { execFileSync } from "node:child_process";

import type { Page } from "playwright-core";

import { openLoop } from "./fixtures/loop.ts";
import { type Any, attempt, here, say } from "./fixtures/measuring.ts";
import { newProfile } from "./fixtures/ordinary-browsers.ts";
import { personAt } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

const sections = (words: readonly [string, string, string]) =>
  words.map((text, i) => `<h2>Section ${i + 1}</h2><p>${text}</p>`).join("");
for (const way of ["open", "served"]) {
  here(`words that change ${way}`, async (cleanUp) => {
    const first = [
      "The border follows the river to the north gate.",
      "Each player starts with four settlers.",
      "The last round ends at midnight.",
    ] as const;
    const changes: Record<string, string> = {
      "moved below": sections([first[1], first[2], first[0]]),
      "one word changed": sections([
        "The border follows the river to the south gate.",
        first[1],
        first[2],
      ]),
      rewritten: sections(["Walls stand where players put them.", first[1], first[2]]),
      deleted: `<h2>Section 2</h2><p>${first[1]}</p>`,
      twice: sections([first[0], first[0], first[2]]),
    };
    let page: Page;
    let ask: (r: Any) => Promise<Any>;
    if (way === "open") {
      const loop = await openLoop(cleanUp);
      page = await loop.open("/next");
      ask = loop.ask as Any;
    } else {
      const served = await serveWithTool(cleanUp);
      page = await (await newProfile("chromium", cleanUp)).newPage();
      await page.goto(`${served.url}next`);
      ask = served.ask as Any;
    }
    const write_ = (html: string) =>
      page.evaluate((next) => {
        document.body.innerHTML = next;
      }, html);
    await write_(sections(first));
    const person = await personAt(page);
    await person.press("Point");
    const box = await page.locator("p").first().boundingBox();
    await person.mark((box?.x ?? 0) + 60, (box?.y ?? 0) + 8);
    await person.write("Which gate?");
    await page.keyboard.press("Control+Enter");
    await person.sees("Sent");
    const result: Record<string, unknown> = {};
    for (const [name, html] of Object.entries({ same: sections(first), ...changes })) {
      await write_(html);
      await page.waitForTimeout(1500);
      const { comment } = await ask({ word: "comments", comment: "c1" });
      result[name] = {
        about: comment.about,
        place: comment.place,
        pins: await person.numbers(),
        row: await person.look((root) =>
          [...root.querySelectorAll(".thread")].map((one) =>
            (one as HTMLElement).textContent.replaceAll("\n", " | ").slice(0, 200),
          ),
        ),
        markAt: await person.look((root) => {
          const path = [...root.querySelectorAll(".marks .line path")].find(
            (one) => one.getAttribute("d") !== "",
          );
          const { x, y } = path?.getBoundingClientRect() ?? { x: -1, y: -1 };
          return [Math.round(x), Math.round(y)];
        }),
        words: await page.evaluate(() =>
          [...document.querySelectorAll("p")].map((one) => [
            Math.round(one.getBoundingClientRect().y),
            one.textContent?.slice(0, 20),
          ]),
        ),
      };
      await write_(sections(first));
      await page.waitForTimeout(500);
    }
    say(`words ${way}`, result);
  });
}

const chat =
  '<!doctype html><title>Chat</title><style>@keyframes up{from{transform:translateY(80px)}to{transform:none}}p{animation:up 3s infinite alternate;background:#ddd;padding:12px}</style><h1>Chat</h1><p id="message-7">Can you meet me at the dock?</p>';
const frames =
  '<iframe name="bubbles" title="Bubbles" style="width:390px;height:300px"></iframe><iframe title="Cards" style="width:390px;height:300px"></iframe><iframe id="tape" style="width:390px;height:300px"></iframe>';
for (const way of ["open", "served"]) {
  here(`frames ${way}`, async (cleanUp) => {
    let page: Page;
    let ask: (r: Any) => Promise<Any>;
    if (way === "open") {
      const loop = await openLoop(cleanUp);
      page = await loop.open("/next");
      ask = loop.ask as Any;
    } else {
      const served = await serveWithTool(cleanUp);
      page = await (await newProfile("chromium", cleanUp)).newPage();
      await page.goto(`${served.url}next`);
      ask = served.ask as Any;
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(
      ([markup, inner]) => {
        document.body.innerHTML = markup;
        for (const frame of document.querySelectorAll("iframe")) {
          frame.srcdoc = inner;
        }
      },
      [frames, chat] as const,
    );
    await page.waitForTimeout(1000);
    const person = await personAt(page);
    await attempt(() => person.press("Expand"));
    for (const [index, top] of [
      [1, 0],
      [2, 300],
      [3, 200],
    ] as const) {
      const said = await attempt(async () => {
        await page.evaluate((y) => scrollTo(0, y), top);
        await page.waitForTimeout(300);
        await person.press("Point");
        const frame = page.locator("iframe").nth(index - 1);
        const at = await frame.boundingBox();
        await page.waitForTimeout(500);
        await page.mouse.move((at?.x ?? 0) + 60, (at?.y ?? 0) + 140);
        await page.waitForTimeout(300);
        await page.mouse.click((at?.x ?? 0) + 60, (at?.y ?? 0) + 140);
        await person.sees("Add");
        await person.write(`Too slow ${index}`);
        await page.keyboard.press("Control+Enter");
        await person.seesNoLonger("Send now");
        await person.seesNoLonger("Sending", 15_000);
        const { comment } = await ask({ word: "comments", comment: `c${index}` });
        return {
          about: comment.about,
          source: comment.target[0].source,
          scope: comment.target[0].scope,
          selector: comment.target[0].selector,
          shots: comment.screenshots?.map((one: Any) => [Object.keys(one), one.viewport]),
        };
      });
      say(`frame ${way} ${index}`, said);
    }
  });
}

here("message field", async (cleanUp) => {
  const { url } = await serveWithTool(cleanUp);
  for (const size of [
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
  ]) {
    const page = await (await newProfile("chromium", cleanUp, { viewport: size })).newPage();
    await page.addInitScript(() => {
      addEventListener("DOMContentLoaded", () => {
        document.body.innerHTML =
          '<p id="said" style="margin:60px 20px">A message</p><textarea id="field" style="position:fixed;left:10%;width:80%;bottom:0;height:90px"></textarea>';
        const field = document.querySelector("#field") as HTMLElement;
        (globalThis as Any).screenFeedback = {
          onReady: (feedback: Any) => {
            const { x, y, width, height } = field.getBoundingClientRect();
            feedback.keepClear({ x, y, width, height });
          },
        };
      });
    });
    await page.goto(`${url}next`);
    await page.waitForTimeout(2500);
    const person = await personAt(page);
    const overlap = async () => {
      const own = await person.look((root) =>
        [...root.querySelectorAll(".desk, .editor, .window")]
          .filter((one) => one.checkVisibility())
          .map((one) => {
            const { x, y, width, height } = one.getBoundingClientRect();
            return [
              one.className,
              Math.round(x),
              Math.round(y),
              Math.round(width),
              Math.round(height),
            ];
          }),
      );
      const box = await page.locator("#field").boundingBox();
      return { own, field: box };
    };
    const before = await overlap();
    await person.press("Point");
    await person.mark(60, 70);
    await person.write("Shorter");
    const whileWriting = await overlap();
    await person.press("Add");
    await attempt(() => person.press("Collapse"));
    await page.waitForTimeout(500);
    say(`message field ${size.width}`, { before, whileWriting, collapsed: await overlap() });
  }
});

here("what the page of a host can take in", async (cleanUp) => {
  const { open, run, folder } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  await person.press("Point");
  await person.mark(200, 60);
  await person.write("From a guest");
  await page.keyboard.press("Control+Enter");
  await person.sees("Sent");
  await person.seesNoLonger("Sending", 15_000);
  const out = `${folder}/out`;
  await run(["export", "--output", out]);
  say(
    "exported",
    execFileSync("find", [out], { encoding: "utf8" })
      .split("\n")
      .map((line) => line.slice(out.length)),
  );
  const second = await openLoop(cleanUp);
  await second.open("/page");
  const waiting = attempt(() => second.run(["listen", "--timeout", "10"]));
  await new Promise((done) => setTimeout(done, 2000));
  const told = await second.run(["import", out]);
  const heard = await waiting;
  say("imported", { told: told.answer, heard: typeof heard === "string" ? heard : heard.answer });
});
