import assert from "node:assert/strict";
import { test } from "node:test";

import { marked, runOn, unfolded } from "./fixtures/acceptance.ts";
import { kinds, newProfile } from "./fixtures/ordinary-browsers.ts";
import { noteRoots } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

const rounds = 15;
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
  const pictures = [...root.querySelectorAll<HTMLImageElement>(".desk .writing-drop img")];
  const words = [...root.querySelectorAll(".desk *")].map((one) => one.textContent ?? "");
  const isMissing = words.some((one) => one.trim().startsWith("Not kept"));
  return `${pictures.filter((one) => one.naturalWidth > 0).length} seen${isMissing ? ", told as not kept" : ""}`;
};
const marksAreShown = (root: ShadowRoot): string | null | undefined =>
  root.querySelector("[aria-label='Show marks']")?.ariaPressed;

for (const kind of kinds) {
  test(`${kind}: loaded again as soon as a picture is saved`, { timeout: 400_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { url } = await serveWithTool(cleanUp);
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
      await run.person.look(dropNoise);
      await run.person.sees("Saving file");
      await run.person.seesNoLonger("Saving file");
      await page.reload();
      await page.waitForTimeout(1500);
      const result = await run.person.look(kept);
      results.push(result);
      if (result !== "1 seen") {
        await run.shot(`round ${round} ${result}`);
      }
      await run.press("Delete");
      await page.waitForTimeout(300);
    }
    run.note(`PICTURES ${results.join(" | ")}`);
    assert.deepEqual(
      results,
      results.map(() => "1 seen"),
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
