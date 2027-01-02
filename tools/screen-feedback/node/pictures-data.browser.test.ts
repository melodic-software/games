import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { onScreen } from "@melodic-software/browser-fixtures";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { silentVideo } from "./fixtures/silent-video.ts";

await import("./fixtures/ordinary-browsers.ts");
const [repository = ""] = import.meta.dirname.split("/tools/screen-feedback");
function say(name: string, picture: Uint8Array): void {
  const parts =
    Buffer.from(picture)
      .toString("base64")
      .match(/.{1,20000}/g) ?? [];
  for (const [at, part] of parts.entries()) {
    process.stdout.write(`PICTURE ${name} ${at + 1}/${parts.length} ${part}\n`);
  }
}

const panels = await onScreen(join(repository, "libraries/tuning-panel/browser"));
const controls = await onScreen(join(repository, "libraries/design-system/browser"));
for (const set of ["light", "dark"] as const) {
  test(`pictures of the panel ${set}`, async (t) => {
    const size = { width: 1366, height: 768 };
    const page = await panels.openPage(t, {
      ...size,
      page: `fixtures/two-lists.html?count=3&set=${set}`,
    });
    const numbers = page.locator(".value-panel .number-window input");
    await numbers.first().fill("10");
    await numbers.first().press("Enter");
    await numbers.nth(1).evaluate((one) => one.setAttribute("aria-invalid", "true"));
    await page.locator(".finder input").fill("Value");
    await page.locator(".finder input").hover();
    await page.waitForTimeout(400);
    say(`panel-${set}`, await page.locator(".value-panel").screenshot());
    assert.ok(page.url());
  });
  test(`pictures of the player ${set}`, async (t) => {
    const size = { width: 1366, height: 1000 };
    const page = await controls.openPage(t, { ...size, page: `fixtures/controls.html?set=${set}` });
    await page.locator("body[data-ready]").waitFor({ state: "attached" });
    await page.evaluate(
      async (folder) => {
        const { openPlayer } = await import(`/@fs${folder}/media-player.ts`);
        const { default: text } = await import(`/@fs${folder}/images.css?inline`);
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(text);
        const root = document.querySelector("[data-screen]")?.shadowRoot;
        root?.adoptedStyleSheets.push(sheet);
        const { node } = openPlayer({ clicked: () => undefined });
        node.hidden = false;
        node.querySelector("input").value = "0.4";
        root?.querySelector(".controls")?.prepend(node);
      },
      join(repository, "tools/design-options/browser/media"),
    );
    await page.waitForTimeout(400);
    say(`player-${set}`, await page.locator(".player-bar").screenshot());
    assert.ok(page.url());
  });
}
test("pictures of the video keys", async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, folder } = await openLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  const path = join(folder, "click.wav");
  writeFileSync(path, Buffer.from(silentVideo().split(",")[1] ?? "", "base64"));
  await person.press("Whole page");
  const chooser = page.waitForEvent("filechooser");
  await person.press("Add files");
  await (await chooser).setFiles([path]);
  await person.press("Open click.wav");
  await person.seesKey("Play");
  await page.waitForTimeout(500);
  const clip = await person.look((root) => {
    const seek = root.querySelector<HTMLInputElement>(".video-keys input");
    if (seek) {
      seek.value = String(Number(seek.max) * 0.4);
    }
    const {
      x = 0,
      y = 0,
      width = 1,
      height = 1,
    } = root.querySelector(".video-keys")?.getBoundingClientRect() ?? {};
    return { x, y, width, height };
  });
  say("video-keys", await page.screenshot({ clip }));
  assert.ok(clip.width > 1);
});
