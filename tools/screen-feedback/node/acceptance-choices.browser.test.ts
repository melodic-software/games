import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { agentWith, expanded, marked, type Run, runOn } from "./fixtures/acceptance.ts";
import { openWholeLoop } from "./fixtures/loop.ts";
import { kinds, newProfile } from "./fixtures/ordinary-browsers.ts";
import { noteRoots } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

const stateIn = {
  toString: () => `(root) => {
    const seen = (one) => one.checkVisibility() && one.textContent.trim();
    const chosen = [...root.querySelectorAll(".filters :checked, .filters [aria-checked=true], .filters [aria-pressed=true]")].map((one) => one.ariaLabel || one.value || one.textContent.trim());
    return JSON.stringify({
      marks: root.querySelector("[aria-label='Show marks']")?.ariaPressed,
      folded: ![...root.querySelectorAll("[aria-label='Collapse']")].some((one) => one.checkVisibility()),
      filter: chosen.join(),
      order: [...root.querySelectorAll(".threads > li")].filter((one) => one.checkVisibility()).map((one) => one.textContent.trim().slice(0, 1)).join(""),
      hide: [...root.querySelectorAll("button")].filter(seen).map((one) => one.textContent.trim()).filter((one) => /(Hide|Show) this mark/.test(one)).join(),
      says: [...root.querySelectorAll(".told, [role=status], [role=alert], .presence")].filter(seen).map((one) => one.textContent.trim().slice(0, 140)).join(" | "),
    });
  }`,
} as unknown as (root: ShadowRoot) => string;

interface Choosing {
  readonly run: Run;
  say(when: string): Promise<void>;
  choose(filter: string, sorting: string): Promise<void>;
  hide(key: string): Promise<void>;
}
function choosing(run: Run): Choosing {
  const { page, press, person, note } = run;
  const say = async (when: string): Promise<void> =>
    note(`STATE ${when}: ${await person.look(stateIn)}`);
  return {
    run,
    say,
    async choose(filter, sorting) {
      await press(filter);
      await press("Sort");
      await press(sorting);
      await press("Show marks");
      await page.waitForTimeout(100);
      await say(`at once after ${filter}, ${sorting}, Show marks`);
    },
    async hide(key) {
      await press("All");
      await press("2");
      await press(key);
      await page.waitForTimeout(100);
      await say(`at once after ${key}`);
      await listAgain(run);
    },
  };
}
const conversation = async (run: Run, when: string): Promise<void> => {
  await run.press("2");
  await run.page.waitForTimeout(400);
  await choosing(run).say(when);
  await listAgain(run);
};
async function listAgain({ page, has }: Run): Promise<void> {
  for (let tries = 0; tries < 4 && !(await has("Files")); tries += 1) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  }
}
async function marksOn(run: Run): Promise<void> {
  const shown = (root: ShadowRoot): string | null | undefined =>
    root.querySelector("[aria-label='Show marks']")?.ariaPressed;
  if ((await run.person.look(shown)) === "false") {
    await run.press("Show marks");
    await run.page.waitForTimeout(600);
  }
}
async function threeComments(run: Run, agent: ReturnType<typeof agentWith>): Promise<void> {
  await expanded(run);
  for (const [selector, words] of [
    ["#new", "First"],
    ["#about", "Second"],
    ["#title", "Third"],
  ] as const) {
    await marked(run, selector);
    await run.write(words);
    await run.press("Add");
  }
  await run.press("Send all");
  await agent.hears();
  await agent.replies(
    ["c1", "done", "Ready"],
    ["c2", "in-progress", "Soon"],
    ["c3", "done", "Fine"],
  );
  await run.page.waitForTimeout(600);
}

for (const kind of kinds) {
  test(`${kind}: choices that are not stored`, { timeout: 600_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const site = await serveWithTool(cleanUp);
    const settings = join(String(process.env.XDG_CONFIG_HOME), "screen-feedback", "settings.json");
    const profile = await newProfile(kind, cleanUp);
    if (kind !== "chromium") {
      await noteRoots(profile);
    }
    const page = await profile.newPage();
    await page.goto(`${site.url}acceptance/plants`);
    const run = await runOn(page, `choices/${kind}`, { looks: false });
    const { step, press, note } = run;
    const { say, choose, hide } = choosing(run);
    await page.waitForTimeout(1500);
    await step("three comments with replies", () =>
      threeComments(run, agentWith(site.ask as never)),
    );
    await step("control: stored", async () => {
      await say("before");
      await hide("Hide this mark");
      await choose("Resolved", "Last updated");
      await page.waitForTimeout(800);
      await say("control");
      await page.reload();
      await page.waitForTimeout(1500);
      await say("control, loaded again");
      await marksOn(run);
      await hide("Show this mark");
      await choose("All", "Number");
      await marksOn(run);
    });
    const good = readFileSync(settings, "utf8");
    await step("the file of the settings is broken", async () => {
      writeFileSync(settings, "{ broken");
      await page.waitForTimeout(800);
      await say("refused, before");
      await press("Show marks");
      await page.waitForTimeout(40);
      await say("refused, Show marks at once");
      await page.waitForTimeout(1500);
      await say("refused, Show marks later");
    });
    await step("folded while it is refused", async () => {
      await press("Collapse");
      await page.waitForTimeout(1500);
      await say("refused, Fold later");
      await expanded(run);
      await page.waitForTimeout(800);
    });
    await step("a setting while it is refused", async () => {
      await press("Settings");
      await press("Stays");
      await page.waitForTimeout(1500);
      await say("refused, a setting later");
    });
    await step("repaired", async () => {
      await page.keyboard.press("Escape");
      writeFileSync(settings, good);
      await page.waitForTimeout(800);
      await press("Show marks");
      await page.waitForTimeout(800);
      await say("repaired, Show marks");
      await marksOn(run);
      await listAgain(run);
      await press("All");
    });
    await step("chosen while the server is away", () =>
      site.isAwayDuring(async () => {
        await page.waitForTimeout(600);
        await say("away, before");
        await hide("Hide this mark");
        await choose("Resolved", "Last updated");
        await page.waitForTimeout(3000);
        await say("away, 3 s later");
        await run.shot("still away");
      }),
    );
    await step("the server is back", async () => {
      await page.waitForTimeout(9000);
      await say("back");
      await page.reload();
      await page.waitForTimeout(1800);
      await say("back, loaded again");
      await marksOn(run);
      await press("All");
      await conversation(run, "back, comment 2");
      note(`FILE after it was away: ${readFileSync(settings, "utf8").replaceAll(/\s+/g, " ")}`);
      await hide("Show this mark");
    });
    await step("chosen while the program hangs", async () => {
      site.signal("SIGSTOP");
      await say("hangs, before");
      await hide("Hide this mark");
      await choose("Open", "Number");
      await page.waitForTimeout(3000);
      await say("hangs, 3 s later");
      site.signal("SIGCONT");
      await page.waitForTimeout(2500);
      await say("goes on");
      await page.reload();
      await page.waitForTimeout(1800);
      await say("goes on, loaded again");
      await marksOn(run);
      await press("All");
      await conversation(run, "goes on, comment 2");
    });
    await step("chosen after the program was killed", async () => {
      site.signal("SIGKILL");
      await page.waitForTimeout(300);
      await choose("Resolved", "Last updated");
      await page.waitForTimeout(9000);
      await say("killed, 9 s later");
      await page.reload();
      await page.waitForTimeout(2500);
      await say("killed, loaded again");
    });
    assert.deepEqual(run.failed(), []);
  });
}

test("driven: choices after the program has died", { timeout: 400_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const loop = await openWholeLoop(cleanUp);
  await loop.browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await loop.open("/acceptance/plants");
  const run = await runOn(page, "choices/driven-dies", { looks: false });
  const { say, choose, hide } = choosing(run);
  await run.step("three comments with replies", () => threeComments(run, agentWith(loop.ask)));
  await run.step("chosen after the program has died", async () => {
    await say("driven, before");
    await loop.kill();
    await hide("Hide this mark");
    await choose("All", "Last updated");
    await page.waitForTimeout(6000);
    await say("driven, 6 s later");
  });
  const again = await loop.open("/acceptance/plants");
  const next = await runOn(again, "choices/driven-again", { looks: false });
  await next.step("opened again", async () => {
    await again.waitForTimeout(1500);
    await choosing(next).say("driven, opened again");
  });
  assert.deepEqual([...run.failed(), ...next.failed()], []);
});
