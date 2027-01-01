import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { test } from "node:test";

import { agentWith, marked, runOn, unfolded } from "./fixtures/acceptance.ts";
import { kinds, newProfile } from "./fixtures/ordinary-browsers.ts";
import { noteRoots } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

const rounds = 12;
async function dropNoise(root: ShadowRoot): Promise<void> {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [900, 600];
  const pen = canvas.getContext("2d");
  for (let at = 0; at < 4000; at += 1) {
    if (pen) {
      pen.fillStyle = `hsl(${Math.random() * 360} 80% 50%)`;
      pen.fillRect(Math.random() * 900, Math.random() * 600, 40, 40);
    }
  }
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(new File(blob ? [blob] : [], "noise.png", { type: "image/png" }));
  const options = { dataTransfer, bubbles: true, composed: true, cancelable: true };
  root.activeElement?.dispatchEvent(new DragEvent("drop", options));
}
const kept = (root: ShadowRoot): string => {
  const isDrawn = (one: HTMLCanvasElement): boolean =>
    one
      .getContext("2d")
      ?.getImageData(0, 0, one.width, one.height)
      .data.some((value) => value > 0) ?? false;
  const all = [...root.querySelectorAll<HTMLCanvasElement>(".desk .writing-pictures canvas")];
  const words = [...root.querySelectorAll(".desk *")].map((one) => one.textContent ?? "");
  const isMissing = words.some((one) => one.trim().startsWith("Not kept"));
  const pictures = all.map((one) => (isDrawn(one) ? "drawn" : "blank")).join(" and ");
  return `${pictures || "none"}${isMissing ? ", told as not kept" : ""}`;
};
const marksAreShown = (root: ShadowRoot): string | null | undefined =>
  root.querySelector("[aria-label='Show marks']")?.ariaPressed;

for (const kind of kinds) {
  test(`${kind}: loaded again as soon as a picture is saved`, { timeout: 400_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { url, ask } = await serveWithTool(cleanUp);
    const agent = agentWith(ask as never);
    const profile = await newProfile(kind, cleanUp);
    if (kind !== "chromium") {
      await noteRoots(profile);
    }
    const page = await profile.newPage();
    await page.goto(`${url}acceptance/plants`);
    const run = await runOn(page, `quick/${kind}-picture`, { looks: false });
    await page.waitForTimeout(1200);
    await unfolded(run);
    const results: string[] = [];
    for (let round = 1; round <= rounds; round += 1) {
      await marked(run, "#new");
      await run.write(`Round ${round}`);
      if (round % 2 === 0) {
        const chooser = page.waitForEvent("filechooser");
        await run.press("Add files");
        await (await chooser).setFiles({
          name: "chosen.png",
          mimeType: "image/png",
          buffer: await page.screenshot(),
        });
      } else {
        await run.person.look(dropNoise);
      }
      await run.person.sees("Saving file");
      await run.person.seesNoLonger("Saving file");
      const before = await run.person.look(kept);
      await page.reload();
      const after: string[] = [];
      for (const wait of [1200, 1000, 2000]) {
        await page.waitForTimeout(wait);
        after.push(await run.person.look(kept));
      }
      results.push(after.at(-1) ?? "");
      run.note(`PICTURE ${round}: before ${before}; after ${after.join(" > ")}`);
      if (round < 3 || after.at(-1) !== "drawn") {
        await run.shot(`round ${round} ${after.at(-1)}`);
      }
      await run.press("Send now");
      await run.person.seesNoLonger("Send now");
      const heard = JSON.stringify(await agent.hears());
      const sizes = [...heard.matchAll(/"path":"([^"]+)"/g)].map(
        ([, path = ""]) => statSync(path).size,
      );
      run.note(`SENT ${round}: ${sizes.join(", ")} bytes; ${heard.slice(0, 700)}`);
    }
    assert.deepEqual(
      results,
      results.map(() => "drawn"),
    );
  });

  test(`${kind}: one key pressed several times quickly`, { timeout: 300_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { url } = await serveWithTool(cleanUp);
    const profile = await newProfile(kind, cleanUp);
    if (kind !== "chromium") {
      await noteRoots(profile);
    }
    const page = await profile.newPage();
    await page.goto(`${url}acceptance/plants`);
    const run = await runOn(page, `quick/${kind}-key`, { looks: false });
    await page.waitForTimeout(1200);
    await unfolded(run);
    await marked(run, "#new");
    await run.write("One mark");
    await run.press("Add");
    const wrong: string[] = [];
    for (let round = 1; round <= 24; round += 1) {
      const times = 2 + (round % 4);
      const before = await run.person.look(marksAreShown);
      const at = await run.person.look((root) => {
        const box = root.querySelector("[aria-label='Show marks']")?.getBoundingClientRect();
        return box && { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      });
      assert.ok(at);
      const seen: unknown[] = [];
      for (let time = 0; time < times; time += 1) {
        await page.mouse.click(at.x, at.y);
        await page.waitForTimeout(30);
        seen.push(await run.person.look(marksAreShown));
      }
      await page.waitForTimeout(700);
      const after = await run.person.look(marksAreShown);
      const isRight = (before === after) === (times % 2 === 0);
      run.note(
        `${times} presses: ${before} > ${seen.join(" ")} > ${after}${isRight ? "" : " WRONG"}`,
      );
      if (!isRight) {
        wrong.push(`round ${round}`);
      }
    }
    await run.shot("at the end");
    assert.deepEqual(wrong, []);
  });
}
