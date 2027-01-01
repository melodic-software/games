import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { createServer } from "vite";

import { callProcess } from "./call-process.ts";
import { findStore } from "./find-store.ts";
import {
  agentWith,
  drivenAt,
  expanded,
  looks,
  marked,
  type Run,
  runOn,
  toThemes,
} from "./fixtures/acceptance.ts";
import { newProfile } from "./fixtures/ordinary-browsers.ts";
import { pages } from "./fixtures/pages.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { screenFeedbackVitePlugin } from "./vite-plugin.ts";

const example = (name: string) =>
  JSON.parse(
    readFileSync(
      join(
        import.meta.dirname,
        "..",
        "schemas",
        "examples",
        `feedback-request.${name}.example.json`,
      ),
      "utf8",
    ),
  );
const chosenIn = (root: ShadowRoot): string =>
  [...root.querySelectorAll("[aria-checked=true], [aria-pressed=true], input:checked")]
    .filter((one) => one.checkVisibility())
    .map(
      (one) =>
        one.ariaLabel || one.textContent?.trim() || one.closest("label")?.textContent?.trim(),
    )
    .join(", ");
const keys = ["Settings", "Themes", "Details", "Close", "Show my answers", "Send all", "Files"];
async function noteKeys({ has, note }: Run, when: string): Promise<void> {
  const there: string[] = [];
  for (const key of keys) {
    if (await has(key)) {
      there.push(key);
    }
  }
  note(`KEYS ${when}: ${there.join(", ")}`);
}

test("control: a choice pressed without a key before", { timeout: 300_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const run = await drivenAt(cleanUp, "answers-control", "/acceptance/plants", {});
  for (const [when, key] of [
    ["without a key", undefined],
    ["after Shift", "Shift"],
    ["after Tab", "Tab"],
    ["with the focus on Details by key", "Details"],
  ] as const) {
    await run.step(when, async () => {
      await run.page.mouse.click(300, 20);
      if (key === "Details") {
        await run.person.look((root) =>
          [...root.querySelectorAll("button")]
            .find((one) => one.checkVisibility() && one.textContent?.trim().startsWith("Details"))
            ?.focus(),
        );
        await run.page.keyboard.press("Enter");
        await run.page.keyboard.press("Enter");
      } else if (key) {
        await run.page.keyboard.press(key);
      }
      await run.ask({
        word: "request",
        request: { ...example("choose"), id: `layout-${key ?? "none"}` },
      } as never);
      await run.person.sees("Which layout");
      await run.page.waitForTimeout(1200);
    });
    await run.step(`${when}, pressed`, async () => {
      await run.press("Board");
      await run.page.waitForTimeout(400);
      run.note(`CHOSEN ${when}: ${await run.person.look(chosenIn)}`);
    });
  }
  assert.deepEqual(run.failed(), []);
});

for (const [name, options] of Object.entries(looks)) {
  test(`answers put away at ${name}`, { timeout: 600_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await drivenAt(cleanUp, `answers-${name}`, "/acceptance/plants", options);
    const { page, person, step, press, has, write, note } = run;
    const ask = async (given: object): Promise<void> =>
      void (await run.ask({ word: "request", request: given } as never));
    const approve = example("approve");
    approve.steps[0].target.selector = "#new";
    const reload = async (): Promise<void> => {
      await page.reload();
      await page.waitForTimeout(1300);
    };
    await step("asked", async () => {
      await ask(approve);
      await person.sees("Is it good to merge?");
    });
    await step("details open", () => press("Details"));
    for (const window of ["Settings", "Themes"]) {
      await step(`${window} over the details`, async () => {
        await (window === "Themes" ? toThemes(run) : press(window));
        await page.waitForTimeout(400);
        await noteKeys(run, `${window} over the details`);
        assert.ok(await has(window === "Themes" ? "Customize theme" : window));
      });
      await step(`${window} closed by Escape`, async () => {
        await page.keyboard.press("Escape");
        await page.waitForTimeout(500);
        await noteKeys(run, `${window} closed by Escape`);
        await person.sees("Is it good to merge?");
      });
    }
    await step("sent", async () => {
      await press("Approve");
      await press("Send");
      await person.sees("Sent. Thank you.");
      note(`HEARD ${JSON.stringify(await run.hears()).slice(0, 900)}`);
      await noteKeys(run, "sent");
    });
    await step("closed", async () => {
      await press("Close");
      await person.seesNoLonger("Sent. Thank you.");
      await noteKeys(run, "closed");
    });
    await step("closed and loaded again", async () => {
      await reload();
      await noteKeys(run, "loaded again");
      assert.ok(!(await has("Withdraw my answers")));
    });
    await step("a comment while they are away", async () => {
      await expanded(run);
      await marked(run, "#title");
      await write("Smaller");
      await noteKeys(run, "writing");
      await press("Send now");
      await person.seesNoLonger("Send now");
      await run.hears();
    });
    await step("shown again", async () => {
      await press("Show my answers");
      await person.sees("Sent. Thank you.");
    });
    await step("details of what was sent", () => press("Details"));
    await step("closed by key", async () => {
      await person.look((root) =>
        [...root.querySelectorAll("button")]
          .find((one) => one.checkVisibility() && one.textContent?.trim() === "Close")
          ?.focus(),
      );
      await page.keyboard.press("Enter");
      await person.seesNoLonger("Sent. Thank you.");
      note(
        `FOCUS after Close by key: ${await person.look((root) => root.activeElement?.ariaLabel ?? root.activeElement?.textContent?.slice(0, 60) ?? "nothing in the tool")}`,
      );
    });
    await step("withdrawn after it was shown again", async () => {
      await press("Show my answers");
      await page.waitForTimeout(500);
      if (await has("Show my answers")) {
        note("The first press on Show my answers did nothing.");
        await press("Show my answers");
      }
      await press("Withdraw my answers");
      await person.sees("Is it good to merge?");
      note(`HEARD ${JSON.stringify(await run.hears()).slice(0, 900)}`);
    });
    await step("answered again and put away", async () => {
      await press("Approve");
      await press("Send");
      await person.sees("Sent. Thank you.");
      await press("Close");
      await person.seesNoLonger("Sent. Thank you.");
      await run.hears();
    });
    await step("another request while the first is away", async () => {
      await ask(example("choose"));
      await person.sees("Which layout");
      await noteKeys(run, "another request");
    });
    await step("the first press on a choice after a key", async () => {
      await press("Board");
      await page.waitForTimeout(400);
      const chosen = (): Promise<string> => person.look(chosenIn);
      note(`CHOSEN by the first press: ${await chosen()}`);
      await press("Board");
      await page.waitForTimeout(400);
      note(`CHOSEN by the second press: ${await chosen()}`);
    });
    await step("the key beside Next", async () => {
      const at = await person.look((root) => {
        const next = [...root.querySelectorAll("button")].find((one) =>
          one.textContent?.trim().startsWith("Next"),
        );
        const box = next?.getBoundingClientRect();
        return box && { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      });
      assert.ok(at);
      await press("Board");
      await run.hit(at);
      await page.waitForTimeout(500);
      await run.hit(at);
      await page.waitForTimeout(500);
      await run.hit(at);
      await page.waitForTimeout(500);
      await noteKeys(run, "after three presses at one place");
    });
    assert.deepEqual(run.failed(), []);
  });
}

test("a page of a real Vite server", { timeout: 300_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  await serveWithTool(cleanUp);
  const root = mkdtempSync(join(tmpdir(), "vite-site-"));
  cleanUp.defer(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "index.html"), pages["/acceptance/plants"] ?? "");
  const server = await createServer({
    root,
    configFile: false,
    logLevel: "warn",
    plugins: [screenFeedbackVitePlugin()],
    server: { port: 0, host: "127.0.0.1" },
  });
  cleanUp.defer(() => server.close());
  await server.listen();
  const store = findStore(root);
  cleanUp.defer(async () => void (await callProcess(store, { word: "close" })));
  const profile = await newProfile("chromium", cleanUp);
  const page = await profile.newPage();
  await page.goto(server.resolvedUrls?.local[0] ?? "");
  const run = await runOn(page, "vite");
  const { step, press, write, person, note, has } = run;
  const agent = agentWith((async (request: never) => {
    const told = await callProcess(store, request);
    return typeof told === "string" ? told : told.answer;
  }) as never);
  await step("opened", async () => {
    await page.waitForTimeout(1200);
    await expanded(run);
  });
  await step("sent", async () => {
    await marked(run, "#new");
    await write("Wider");
    await press("Send now");
    await person.seesNoLonger("Send now");
  });
  await step("answered", async () => {
    note(`HEARD ${JSON.stringify(await agent.hears()).slice(0, 900)}`);
    await agent.replies(["c1", "done", "It is wider"]);
    await page.waitForTimeout(800);
    await run.rows("after the answer");
  });
  await step("the page changes on disk", async () => {
    await marked(run, "#title");
    await write("Half a sen");
    writeFileSync(
      join(root, "index.html"),
      (pages["/acceptance/plants"] ?? "").replace("Watering plan", "New watering plan"),
    );
    await page.waitForTimeout(2500);
    note(
      `AFTER THE CHANGE: ${await page.locator("#title").innerText()}; field: ${(await has("Send now")) ? await person.words("Comment") : "closed"}`,
    );
  });
  await step("the comment whose thing has changed is added", async () => {
    await press("Add");
    await page.waitForTimeout(500);
    await run.rows("with the changed thing");
  });
  assert.deepEqual(run.failed(), []);
});
