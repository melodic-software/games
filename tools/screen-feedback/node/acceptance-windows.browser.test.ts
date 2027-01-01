import assert from "node:assert/strict";
import { test } from "node:test";

import { agentWith, drivenAt, expanded, longRefusal, marked } from "./fixtures/acceptance.ts";

const looks = {
  "1280-light": {},
  "1280-dark": { colorScheme: "dark" },
  "2560-light": { viewport: { width: 2560, height: 1440 } },
  forced: { forcedColors: "active", colorScheme: "dark" },
  "zoom-200": { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 },
} as const;
const windowsIn = (root: ShadowRoot): string =>
  [...root.querySelectorAll(".own-window, .desk, .page-lists")]
    .filter((one) => one.checkVisibility())
    .map((one) => {
      const { left, top, right, bottom } = one.getBoundingClientRect();
      const isOut = left < 0 || top < 0 || right > innerWidth || bottom > innerHeight;
      return `${one.className.split(" ")[0]} ${Math.round(left)},${Math.round(top)}-${Math.round(right)},${Math.round(bottom)}${isOut ? " OFF SCREEN" : ""}`;
    })
    .join(" ; ");
const answerIn = (root: ShadowRoot): string => {
  const one = root.querySelector(".page-lists .answer:not(:empty)");
  const box = one?.getBoundingClientRect();
  return box ? `from ${Math.round(box.top)} to ${Math.round(box.bottom)}` : "no answer";
};

for (const [name, options] of Object.entries(looks)) {
  test(`windows of their own at ${name}`, { timeout: 400_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await drivenAt(cleanUp, `windows-${name}`, "/acceptance/plants", options);
    const { page, person, step, press, write, note, has } = run;
    const agent = agentWith(run.ask as never);
    const say = async (when: string): Promise<void> => {
      await page.waitForTimeout(500);
      note(`WINDOWS ${when}: ${await person.look(windowsIn)}`);
    };
    await step("a comment with a question", async () => {
      await expanded(run);
      await marked(run, "#new");
      await write("Wider");
      await press("Send now");
      await agent.hears();
      await agent.replies(["c1", "question", "How wide?"]);
      await person.sees("How wide?");
    });
    await step("files out of the panel", async () => {
      await press("Files");
      await press("Detach Files");
      await say("files out");
    });
    await step("page actions beside it", async () => {
      await page.evaluate(
        ({ refusal }) => {
          const entries = [1, 2, 3].map((at) => ({
            id: `l${at}`,
            title: `Level ${at}`,
            description: "Saved today",
            actions: [
              { id: "load", title: "Load" },
              { id: "delete", title: "Delete", disabledReason: refusal },
            ],
          }));
          const lists = {
            read: () => [{ id: "levels", title: "Levels", entries }],
            act: () => Promise.reject(new Error(refusal)),
          };
          Object.assign(globalThis, { screenFeedback: { lists } });
        },
        { refusal: longRefusal },
      );
      await page.waitForTimeout(600);
      await press("Page actions");
      await say("page actions");
    });
    await step("refused beside it", async () => {
      await press("Load: Level 3");
      await say("refused");
      note(`ANSWER ${await person.look(answerIn)}`);
    });
    await step("the conversation", async () => {
      await page.keyboard.press("Escape");
      await expanded(run);
      await press("Open comment 1");
      await say("conversation");
    });
    await step("the conversation out of the panel", async () => {
      if (await has("Detach Conversation")) {
        await press("Detach Conversation");
      }
      await say("conversation out");
    });
    await step("loaded again", async () => {
      await page.reload();
      await page.waitForTimeout(1500);
      await expanded(run);
      await say("loaded again");
    });
    await step("everything back in the panel", async () => {
      while (await has("In the panel")) {
        await press("In the panel");
        await page.waitForTimeout(300);
      }
      await say("all back");
    });
    assert.deepEqual(run.failed(), []);
  });
}
