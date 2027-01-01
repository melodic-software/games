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
const headIn = (root: ShadowRoot): string => {
  const head = root.querySelector(".editor.own-window");
  const keys = [...(head?.querySelectorAll("button") ?? [])].filter((one) => one.checkVisibility());
  const boxOf = (one: Element): DOMRect => one.getBoundingClientRect();
  const words = [...(head?.querySelectorAll(".name > div > *") ?? [])].filter(
    (one) => one.checkVisibility() && one.textContent !== "",
  );
  return words
    .map((one) => {
      const box = boxOf(one);
      const isCut = one.scrollWidth > one.clientWidth + 1;
      const under = keys.filter((key) => {
        const other = boxOf(key);
        return (
          !key.contains(one) &&
          other.left < box.right - 1 &&
          other.right > box.left + 1 &&
          other.top < box.bottom - 1 &&
          other.bottom > box.top + 1
        );
      });
      return `"${one.textContent}" ${Math.round(box.width)} px${isCut ? " CUT" : ""}${under.length > 0 ? " BESIDE A KEY IN ITS BOX" : ""}`;
    })
    .join(" ; ");
};
const reachableIn = (root: ShadowRoot): { x: number; y: number } | undefined =>
  [...root.querySelectorAll('button[aria-label="In the panel"]')]
    .filter((one) => one.checkVisibility())
    .map((one) => ({ one, box: one.getBoundingClientRect() }))
    .map(({ one, box }) => ({ one, x: box.x + box.width / 2, y: box.y + box.height / 2 }))
    .filter(({ one, x, y }) => one.contains(root.elementFromPoint(x, y)))
    .map(({ x, y }) => ({ x, y }))[0];
const coveredIn = (root: ShadowRoot): string => {
  const isInFrontOf = (key: Element): boolean => {
    const { left, top, width, height } = key.getBoundingClientRect();
    const front = root.elementFromPoint(left + width / 2, top + height / 2);
    return front !== null && (key.contains(front) || front.contains(key));
  };
  return [...root.querySelectorAll(".own-window button, .desk button")]
    .filter((one) => one.checkVisibility() && !isInFrontOf(one))
    .map((one) => one.ariaLabel ?? one.textContent)
    .join(", ");
};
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
      note(`HEAD ${when}: ${await person.look(headIn)}`);
      note(`COVERED KEYS ${when}: ${await person.look(coveredIn)}`);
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
      await press("1");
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
      for (let times = 0; times < 3 && (await has("In the panel")); times += 1) {
        const at = await person.look(reachableIn);
        if (at) {
          await page.mouse.click(at.x, at.y);
        } else {
          note('NO KEY "In the panel" CAN BE REACHED BY THE POINTER');
          await person.pressByKeyboard("In the panel");
        }
        await page.waitForTimeout(400);
      }
      assert.equal(await has("In the panel"), false);
      await say("all back");
    });
    assert.deepEqual(run.failed(), []);
  });
}
