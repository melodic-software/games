import assert from "node:assert/strict";
import { test } from "node:test";

import {
  type Driven,
  drivenAt,
  expanded,
  looks,
  offerSaves,
  showLevels,
} from "./fixtures/acceptance.ts";

const wide390 = { viewport: { width: 390, height: 844 } };
const allLooks = {
  ...looks,
  "390-mouse": wide390,
  "390-forced": { ...wide390, forcedColors: "active", colorScheme: "light" },
} as const;

interface Key {
  readonly name: string;
  readonly x: number;
  readonly y: number;
}
const keysIn = (root: ShadowRoot): Key[] =>
  [...root.querySelectorAll<HTMLElement>(".page-lists button")].map((one) => {
    const { x, y, width, height } = one.getBoundingClientRect();
    return { name: one.ariaLabel ?? "", x: x + width / 2, y: y + height / 2 };
  });
const showKey = (root: ShadowRoot, name: string): void =>
  [...root.querySelectorAll(".page-lists button")]
    .find((one) => one.ariaLabel === name)
    ?.scrollIntoView({ block: "nearest" });
const nameAt = (root: ShadowRoot, at: { readonly x: number; readonly y: number }): string => {
  const one = root.elementFromPoint(at.x, at.y);
  return one?.closest("button")?.ariaLabel ?? `no button (${one?.className || one?.localName})`;
};
const colorsIn = (root: ShadowRoot): string => {
  const entry = root.querySelector(".page-lists li");
  const parts = {
    title: entry?.querySelector("span"),
    answer: entry?.querySelector(".answer"),
    load: entry?.querySelector("button"),
    refused: entry?.querySelector("[aria-disabled=true]"),
  };
  return Object.entries(parts)
    .map(([name, one]) => {
      if (!one) {
        return `${name}: not there`;
      }
      const { color, backgroundColor, border, fontWeight, opacity } = getComputedStyle(one);
      return `${name}: ${color} on ${backgroundColor}, border ${border}, weight ${fontWeight}, opacity ${opacity}`;
    })
    .join(" ; ");
};

const focusIn = ({ activeElement: one }: ShadowRoot): string => {
  if (!one) {
    return "nothing in the tool";
  }
  const { outline, outlineOffset } = getComputedStyle(one);
  const { top, bottom } = one.getBoundingClientRect();
  const heading = one.closest("section")?.querySelector("h3")?.getBoundingClientRect().bottom;
  return `${one.localName} "${one.ariaLabel ?? one.textContent?.slice(0, 50)}", outline ${outline}, offset ${outlineOffset}, from ${Math.round(top)} to ${Math.round(bottom)}, ring ${one.matches(":focus-visible")}, heading ends at ${Math.round(heading ?? 0)}`;
};

interface Told {
  readonly id: number | undefined;
  readonly says: string;
  readonly role: string;
  readonly properties: string;
}
async function treeOf({ page }: Driven): Promise<readonly Told[]> {
  const driver = await page.context().newCDPSession(page);
  const { nodes } = await driver.send("Accessibility.getFullAXTree");
  await driver.detach();
  const byId = new Map(nodes.map((one) => [one.nodeId, one]));
  const textOf = (id: string): string => {
    const one = byId.get(id);
    const own = one?.role?.value === "StaticText" ? String(one.name?.value ?? "") : "";
    return own + (one?.childIds ?? []).map(textOf).join("");
  };
  return nodes
    .filter(({ ignored, role }) => !ignored && ["status", "alert", "button"].includes(role?.value))
    .map(({ nodeId, backendDOMNodeId, role, name, description, properties = [] }) => ({
      id: backendDOMNodeId,
      role: String(role?.value),
      says: role?.value === "button" ? String(name?.value) : textOf(nodeId),
      properties: [
        ...(description?.value ? [`description "${description.value}"`] : []),
        ...properties.map((one) => `${one.name} ${one.value.value}`),
      ].join(", "),
    }));
}

for (const [name, options] of Object.entries(allLooks)) {
  test(`what a screen reader is given at ${name}`, { timeout: 300_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await drivenAt(cleanUp, `list-entries-${name}`, "/acceptance/house", options);
    const { page, person, step, press, note } = run;
    await expanded(run);
    const regions = async (when: string): Promise<readonly Told[]> => {
      const live = (await treeOf(run)).filter(({ role }) => role !== "button");
      const full = live.filter(({ says }) => says !== "");
      note(`TREE ${when}: ${live.length} live regions, ${full.length} with words`);
      for (const { id, role, says, properties } of full) {
        note(`  ${role} #${id} "${says}" (${properties})`);
      }
      return live;
    };
    for (const isChanging of [false, true]) {
      const kind = isChanging ? "the list changes" : "the list stays";
      await step(`tree, ${kind}`, async () => {
        await showLevels(run, 2, isChanging);
        const before = await regions(`${kind}, before`);
        await press("Delete: Level 1");
        await page.waitForTimeout(400);
        const after = await regions(`${kind}, refused`);
        const answer = after.find(({ says }) => says.startsWith("The levels stay"));
        assert.ok(answer, "The answer is in a live region.");
        note(
          `REGION ${kind}: ${before.some(({ id }) => id === answer.id) ? "was there before its words" : "CAME TOGETHER WITH ITS WORDS"}`,
        );
        const keys = (await treeOf(run)).filter(({ says }) => says.endsWith(": Level 1"));
        note(
          `BUTTONS ${kind}: ${keys.map((one) => `"${one.says}" (${one.properties})`).join(" ; ")}`,
        );
        note(`COLORS ${kind}: ${await person.look(colorsIn)}`);
        note(`FOCUS ${kind}: ${await person.focused()}`);
      });
      await step(`tree after an action that works, ${kind}`, async () => {
        await press("Load: Level 1");
        await page.waitForTimeout(1300);
        await regions(`${kind}, after an action that works`);
        note(`FOCUS ${kind}, after an action that works: ${await person.focused()}`);
      });
      await step(`tree after an action that fails, ${kind}`, async () => {
        const before = await regions(`${kind}, before the failure`);
        await page.evaluate(() => {
          const { lists } = Reflect.get(globalThis, "screenFeedback");
          const { act } = lists;
          lists.act = async (...given: readonly string[]) => {
            await act(...given);
            throw new Error("The level is damaged.");
          };
        });
        await press("Load: Level 2");
        await page.waitForTimeout(1300);
        const after = await regions(`${kind}, failed`);
        const answer = after.find(({ says }) => says.includes("damaged"));
        assert.ok(answer, "The reason is in a live region.");
        note(
          `REGION ${kind}, failed: ${before.some(({ id }) => id === answer.id) ? "was there before its words" : "CAME TOGETHER WITH ITS WORDS"}`,
        );
      });
    }
    assert.deepEqual(run.failed(), []);
  });

  test(`an entry is deleted at ${name}`, { timeout: 300_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await drivenAt(cleanUp, `list-deleted-${name}`, "/acceptance/house", options);
    const { page, person, step, press, note } = run;
    await expanded(run);
    await step("saved games", async () => {
      await offerSaves(run, [
        "Autumn",
        "Winter",
        "A long winter in the glass house by the river",
        "Spring",
      ]);
    });
    for (const [at, title] of [
      "Winter",
      "Spring",
      "Autumn",
      "A long winter in the glass house by the river",
    ].entries()) {
      await step(`${at + 1}: ${title} is deleted by key`, async () => {
        await person.goToKey(`Delete: ${title}`);
        await page.keyboard.press("Enter");
        await page.waitForTimeout(500);
        note(`DELETED ${title} by key, the focus is at: ${await person.look(focusIn)}`);
      });
    }
    await step("one Tab later", async () => {
      await page.keyboard.press("Tab");
      note(`AFTER ALL, one Tab later: ${await person.focused()}`);
    });
    await step("deleted by the pointer", async () => {
      await offerSaves(run, ["Autumn", "Winter", "Spring"]);
      await press("Delete: Winter");
      await page.waitForTimeout(500);
      note(`DELETED Winter by the pointer, the focus is at: ${await person.look(focusIn)}`);
    });
    assert.deepEqual(run.failed(), []);
  });

  test(`the answer goes away at ${name}`, { timeout: 600_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await drivenAt(cleanUp, `list-moves-${name}`, "/acceptance/house", options);
    const { page, person, step, press, note, hit } = run;
    await expanded(run);
    const acted = (): Promise<string> => page.evaluate("acted.splice(0).join()");
    const keys = (): Promise<Key[]> => person.look(keysIn);
    const movedSince = async (before: readonly Key[]): Promise<string> => {
      const now = new Map((await keys()).map((one) => [one.name, one.y]));
      const moved = before.map((one) => [one.name, Math.round((now.get(one.name) ?? 0) - one.y)]);
      return (
        moved
          .filter(([, by]) => by !== 0)
          .map(([key, by]) => `${key} ${by}`)
          .join(", ") || "nothing"
      );
    };
    const pressTwice = async (when: string, name_: string): Promise<void> => {
      await person.look(showKey, name_);
      await page.waitForTimeout(300);
      const before = await keys();
      const at = before.find((one) => one.name === name_) ?? assert.fail(`${name_} is not there.`);
      await acted();
      const seen = [await person.look(nameAt, at)];
      await hit(at);
      const begun = performance.now();
      while (performance.now() - begun < 1500) {
        const now = await person.look(nameAt, at);
        if (now !== seen.at(-1)) {
          seen.push(`${now}`);
          note(
            `  ${when}: after ${Math.round(performance.now() - begun)} ms ${now} is at the point`,
          );
        }
        await page.waitForTimeout(20);
      }
      const first = await acted();
      const moved = await movedSince(before);
      await run.shot(`${when}, after one press`);
      await hit(at);
      await page.waitForTimeout(1200);
      const second = await acted();
      const isRight = seen.length === 1 && first === second;
      note(
        `TWICE ${when}: ${seen.join(" > ")}; first press: ${first || "nothing"}; second: ${second || "nothing"}; moved: ${moved}${isRight ? "" : " WRONG"}`,
      );
    };
    for (const [count, levels] of [
      [2, [1, 2]],
      [12, [1, 6, 12]],
    ] as const) {
      for (const isChanging of [false, true]) {
        const kind = `${count}${isChanging ? ", the list changes" : ""}`;
        await step(`a list of ${kind}`, () => showLevels(run, count, isChanging));
        for (const level of levels) {
          await step(`refused and then loaded, ${level} of ${kind}`, async () => {
            await press(`Delete: Level ${level}`);
            await page.waitForTimeout(400);
            await pressTwice(`${level} of ${kind}`, `Load: Level ${level}`);
          });
        }
        await step(`another entry is loaded, ${kind}`, async () => {
          await press("Delete: Level 1");
          await page.waitForTimeout(400);
          await pressTwice(`answer at 1, 2 of ${kind}`, "Load: Level 2");
        });
      }
    }
    assert.deepEqual(run.failed(), []);
  });
}
