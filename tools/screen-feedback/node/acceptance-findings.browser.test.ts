import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { BrowserContextOptions } from "playwright-core";

import { agentWith, dropNoise, expanded, marked, type Run, runOn } from "./fixtures/acceptance.ts";
import {
  type Box,
  colorAt,
  contrast,
  faultsOfRing,
  type Picture,
  ringOf,
} from "./fixtures/acceptance-pixels.ts";
import { pictureIn } from "./fixtures/acceptance-png.ts";
import { type Kind, kinds, newProfile } from "./fixtures/ordinary-browsers.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

const folder = process.env.ACCEPTANCE_PICTURES ?? "/tmp/acceptance-pictures";
const examples = join(import.meta.dirname, "..", "schemas", "examples");
const limit = { timeout: 300_000 };
const wide = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 };
const zoomed = { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 };
const phone = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2,
};
const forced = { forcedColors: "active", colorScheme: "dark" } as const;

interface Opened extends Run {
  readonly agent: ReturnType<typeof agentWith>;
  readonly open: readonly string[];
  say(finding: string, isGood: boolean, words: string): void;
  asks(name: string, change?: (given: never) => void): Promise<void>;
}
async function opened(
  cleanUp: AsyncDisposableStack,
  kind: Kind,
  name: string,
  { isMobile, ...options }: BrowserContextOptions,
  path = "acceptance/house",
): Promise<Opened> {
  const { url, ask } = await serveWithTool(cleanUp);
  const profile = await newProfile(kind, cleanUp, {
    ...options,
    ...(isMobile && kind !== "firefox" && { isMobile }),
  });
  const page = await profile.newPage();
  await page.goto(url + path);
  const run = await runOn(page, `${name}-${kind}`, {
    isTouch: options.hasTouch === true,
    looks: false,
  });
  await page.waitForTimeout(1200);
  const agent = agentWith(ask as never);
  const open: string[] = [];
  mkdirSync(folder, { recursive: true });
  return {
    ...run,
    agent,
    open,
    say(finding, isGood, words) {
      const line = [finding, isGood ? "closed" : "OPEN", kind, name, words].join(" ;; ");
      appendFileSync(join(folder, "findings.txt"), `${line}\n`);
      if (!isGood) {
        open.push(line);
      }
    },
    async asks(example, change) {
      const given = JSON.parse(
        readFileSync(join(examples, `feedback-request.${example}.example.json`), "utf8"),
      );
      change?.(given as never);
      await agent.ask({ word: "request", request: given } as never);
    },
  };
}

const shareSeen = (root: ShadowRoot, selector: string): number => {
  const one = [...root.querySelectorAll(selector)].findLast((at) => at.checkVisibility());
  if (!one) {
    return 0;
  }
  const { left, top, width, height } = one.getBoundingClientRect();
  const places = [0.06, 0.28, 0.5, 0.72, 0.94].flatMap((across) =>
    Array.from({ length: 10 }, (_, at) => [
      left + width * across,
      top + (height * (at + 0.5)) / 10,
    ]),
  );
  const isHit = ([x = 0, y = 0]: number[]): boolean => {
    const front = root.elementFromPoint(x, y);
    return front !== null && one.contains(front);
  };
  return places.filter(isHit).length / places.length;
};
const lastMessage = ".editor .said > li:last-child p";
const field = ".editor textarea.writing-field";

async function asksHowWide(run: Opened, question: string, hasFile = false): Promise<void> {
  const { page, person, press, write, agent } = run;
  await marked(run, "#open");
  await write("Wider, please. It is hard to hit with gloves on.");
  if (hasFile) {
    await person.look(dropNoise).catch(() => undefined);
    await page.waitForTimeout(1500);
  }
  await press("Send now");
  await person.seesNoLonger("Send now");
  await agent.hears();
  await agent.replies(["c1", "question", question]);
  await expanded(run);
  await person.sees(question.slice(0, 20));
  await press("1");
  await page.waitForTimeout(700);
}
const long =
  "Should it be as wide as the two beds beside it, or only as wide as the longest word in the other languages that we have today?";

for (const kind of kinds) {
  for (const [name, question] of [
    ["a short question", "How wide?"],
    ["a long question", long],
  ] as const) {
    test(`${kind}: B29, B28, the detached conversation at 200 %, ${name}`, limit, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const run = await opened(cleanUp, kind, `b29-${name.split(" ")[1]}`, zoomed);
      const { page, person, press, shot, say, write } = run;
      await asksHowWide(run, question);
      await press("Detach Conversation");
      const measure = async (when: string): Promise<void> => {
        await page.waitForTimeout(600);
        await shot(when);
        const [message, reply, send] = await Promise.all(
          [lastMessage, field, ".editor footer .go"].map((one) => person.look(shareSeen, one)),
        );
        const lines = await person.look((root, selector) => {
          const one = [...root.querySelectorAll(selector)].at(-1);
          const style = one && getComputedStyle(one);
          return one && style
            ? one.getBoundingClientRect().height / Number.parseFloat(style.lineHeight)
            : 0;
        }, lastMessage);
        const seenLines = (message ?? 0) * lines;
        const isGood = (reply ?? 0) > 0.9 && (send ?? 0) > 0.9 && seenLines > 0.9;
        say(
          "B29",
          isGood,
          when +
            ": message " +
            message +
            " of " +
            lines.toFixed(1) +
            " lines, field " +
            reply +
            ", Send now " +
            send,
        );
      };
      await measure("detached");
      await press("Reply");
      await measure("the focus is in Reply");
      await write("Two beds wide");
      await measure("written");
      await run.asks("approve");
      await person.sees("Is it good to merge?");
      await press("Request changes");
      await page.waitForTimeout(500);
      for (const key of ["Next", "Send"]) {
        const isTold = await person.look((root) =>
          [...root.querySelectorAll(".told")].some(
            (one) => one.checkVisibility() && one.textContent.includes("needs a few words"),
          ),
        );
        if (!isTold && (await run.has(key))) {
          await press(key).catch(() => undefined);
          await page.waitForTimeout(500);
        }
      }
      await shot("a request asks for words");
      const keys = await Promise.all(
        [".editor footer .button:not(.go)", ".editor footer .go"].map((one) =>
          person.look(shareSeen, one),
        ),
      );
      say(
        "B28",
        keys.every((one) => one > 0.9),
        `Add ${keys[0]}, Send now ${keys[1]}`,
      );
      assert.deepEqual(run.open, []);
    });
  }

  for (const hasFile of [false, true]) {
    test(`${kind}: B30, a reply on a phone, file ${hasFile}`, limit, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const run = await opened(cleanUp, kind, `b30-${hasFile ? "file" : "words"}`, phone);
      const { page, person, press, shot, say } = run;
      await asksHowWide(run, "How wide?", hasFile);
      const before = await person.look(shareSeen, lastMessage);
      await shot("before the first letter");
      await press("Reply");
      const shares: number[] = [];
      for (const letter of "Two beds wide") {
        await page.keyboard.type(letter);
        await page.waitForTimeout(150);
        shares.push(await person.look(shareSeen, lastMessage));
      }
      await page.waitForTimeout(900);
      shares.push(await person.look(shareSeen, lastMessage));
      await shot("written");
      say("B30", Math.min(before, ...shares) > 0.9, `before ${before}, then ${shares.join(" ")}`);
      assert.deepEqual(run.open, []);
    });
  }

  test(`${kind}: B25, one left edge with the panel at the left`, limit, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await opened(cleanUp, kind, "b25", wide);
    const { page, person, press, shot, say } = run;
    await asksHowWide(run, "How wide?");
    await page.keyboard.press("Escape");
    for (const place of ["Left", "Right"]) {
      await press("Position");
      await press(place);
      await page.waitForTimeout(700);
      for (const when of ["nothing open", "conversation open"]) {
        if (when === "conversation open") {
          await press("1");
          await page.waitForTimeout(700);
        }
        await shot(`${place}, ${when}`);
        const edges = await person.look((root) => {
          const edgeOf = (one: Element): number => {
            const range = document.createRange();
            range.selectNodeContents(one);
            return range.getBoundingClientRect().left;
          };
          const desk = root.querySelector(".desk")?.getBoundingClientRect().left ?? 0;
          const all = [
            ...root.querySelectorAll(
              ".pane-title, .pane > header button:first-of-type, .threads h3, .threads .group, .editor header .badge, .editor .writing-field",
            ),
          ].filter((one) => one.checkVisibility());
          return all.map((one) => {
            const isBox = one.matches(".badge, textarea, button");
            const left = isBox ? one.getBoundingClientRect().left : edgeOf(one);
            return (
              (one.ariaLabel || one.textContent || one.localName).trim().slice(0, 20) +
              "=" +
              (left - desk).toFixed(1)
            );
          });
        });
        const title = edges.find((one) => one.startsWith("Conversation="));
        const at = Number(title?.split("=")[1] ?? 0);
        say("B25", at < 24, `${place}, ${when}: ${edges.join(", ")}`);
      }
      await page.keyboard.press("Escape");
    }
    assert.deepEqual(run.open, []);
  });

  test(`${kind}: B32, a hint goes with its request`, limit, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await opened(cleanUp, kind, "b32", wide);
    const { page, person, press, shot, say } = run;
    const isTold = (words: string): Promise<boolean> =>
      person.look(
        (root, wanted) =>
          [...root.querySelectorAll("*")].some(
            (one) =>
              one.checkVisibility() &&
              [...one.childNodes].some(
                (node) => node instanceof Text && node.data.includes(wanted),
              ),
          ),
        words,
      );
    await run.asks("choose");
    await person.sees("Which layout");
    await press("Board");
    await page.waitForTimeout(900);
    for (let tries = 0; tries < 3 && !(await isTold("or keep")); tries += 1) {
      await press("Next");
      await page.waitForTimeout(700);
    }
    await shot("the hint is there");
    const was = await isTold("or keep");
    await run.asks("guide");
    await person.sees("Did it work?");
    await page.waitForTimeout(600);
    await shot("the next request");
    const isLeft = await isTold("or keep");
    say("B32", was && !isLeft, `hint seen before: ${was}, with the next request: ${isLeft}`);
    assert.deepEqual(run.open, []);
  });
}

const looks = { light: {}, dark: { colorScheme: "dark" }, forced } as const;
for (const kind of kinds) {
  for (const [look, options] of Object.entries(looks)) {
    test(`${kind}: B31, the ring of the messages, ${look}`, limit, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const run = await opened(cleanUp, kind, `b31-${look}`, { ...wide, ...options });
      const { page, person, press, shot, say } = run;
      await asksHowWide(run, "How wide?");
      for (const place of ["in the panel", "in its own window"]) {
        if (place !== "in the panel") {
          await press("Detach Conversation");
          await page.waitForTimeout(600);
        }
        await press("Reply");
        const isThere = (): Promise<boolean> =>
          person.look((root) => root.activeElement?.matches(".talk") === true);
        for (let times = 0; times < 12 && !(await isThere()); times += 1) {
          await page.keyboard.press("Shift+Tab");
        }
        await page.waitForTimeout(400);
        const isReached = await isThere();
        await shot(`messages with the focus ${place}`);
        const focus = pictureIn(await page.screenshot({ animations: "disabled" }));
        const box = await person.look((root): Box => {
          const { left, top, right, bottom } =
            root.querySelector(".talk")?.getBoundingClientRect() ?? new DOMRect();
          return { left, top, right, bottom };
        });
        await person.look((root) => (root.activeElement as HTMLElement | null)?.blur());
        await page.waitForTimeout(400);
        const rest = pictureIn(await page.screenshot({ animations: "disabled" }));
        const ring = ringOf(rest, focus, box, 2);
        const faults = faultsOfRing(ring);
        say(
          "B31",
          isReached && faults.length === 0,
          place +
            ", reached by Tab: " +
            isReached +
            "; " +
            (faults.join("; ") || "whole") +
            "; " +
            JSON.stringify(ring),
        );
      }
      assert.deepEqual(run.open, []);
    });
  }
}

function contrastIn(picture: Picture, { left, top, right, bottom }: Box, scale: number): number {
  const counts = new Map<string, number>();
  const colors: (readonly [number, number, number])[] = [];
  for (let y = Math.ceil(top * scale); y < Math.floor(bottom * scale); y += 1) {
    for (let x = Math.ceil(left * scale); x < Math.floor(right * scale); x += 1) {
      const color = colorAt(picture, x, y);
      colors.push(color);
      counts.set(color.join(), (counts.get(color.join()) ?? 0) + 1);
    }
  }
  const [most] = [...counts].sort((a, b) => b[1] - a[1]);
  const [red = 0, green = 0, blue = 0] = (most?.[0] ?? "").split(",").map(Number);
  const strengths = colors.map((one) => contrast(one, [red, green, blue])).sort((a, b) => b - a);
  return strengths[3] ?? 1;
}
interface Sign {
  readonly name: string;
  readonly isWords: boolean;
  readonly box: Box;
}
const signsOf = (root: ShadowRoot, at: string): Sign[] => {
  const control = root.querySelector(`[data-finding="${at}"]`);
  const plain = ({ left, top, right, bottom }: DOMRect): Box => ({ left, top, right, bottom });
  const isSeen = (one: Element | null): boolean =>
    one?.checkVisibility({ opacityProperty: true, visibilityProperty: true }) === true &&
    !one.closest(".unseen");
  const all = control ? [control, ...control.querySelectorAll("*:not(svg *)")] : [];
  return all.filter(isSeen).flatMap((one): Sign[] => {
    if (one.localName === "svg") {
      return [{ name: "icon", isWords: false, box: plain(one.getBoundingClientRect()) }];
    }
    return [...one.childNodes].flatMap((node) => {
      if (!(node instanceof Text) || node.data.trim() === "") {
        return [];
      }
      const range = document.createRange();
      range.selectNodeContents(node);
      const [line] = range.getClientRects();
      return line && line.width > 2
        ? [{ name: node.data.trim().slice(0, 24), isWords: true, box: plain(line) }]
        : [];
    });
  });
};
for (const kind of kinds) {
  for (const [look, options] of Object.entries(kind === "chromium" ? looks : { forced })) {
    test(`${kind}: B33, what a held control shows, ${look}`, { timeout: 700_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const run = await opened(cleanUp, kind, `b33-${look}`, { ...wide, ...options });
      const { page, person, press, shot, say } = run;
      await asksHowWide(run, "How wide?");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
      const weak: string[] = [];
      let count = 0;
      const pictures = join(folder, `b33-${look}-${kind}`);
      for (const view of ["list", "settings", "themes", "conversation"]) {
        if (view === "settings") {
          await press("Settings");
        } else if (view === "themes") {
          await press("Themes");
        } else if (view === "conversation") {
          await page.keyboard.press("Escape");
          await page.keyboard.press("Escape");
          await page.waitForTimeout(400);
          await press("1");
        }
        await page.waitForTimeout(700);
        const controls = await person.look((root) =>
          [
            ...root.querySelectorAll<HTMLElement>("button:not(:disabled, [aria-disabled=true])"),
          ].flatMap((one, at) => {
            one.dataset.finding = String(at);
            const { left, top, width, height } = one.getBoundingClientRect();
            const [x, y] = [left + width / 2, top + height / 2];
            const isInFront = one.contains(root.elementFromPoint(x, y));
            const name = (one.ariaLabel || one.textContent).trim().slice(0, 30);
            return one.checkVisibility() && width > 3 && isInFront
              ? [{ at: String(at), name, x, y, left, top, width, height }]
              : [];
          }),
        );
        for (const { at, name, x, y, left, top, width, height } of controls) {
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.waitForTimeout(220);
          const clip = {
            x: Math.max(0, left - 6),
            y: Math.max(0, top - 6),
            width: width + 12,
            height: height + 12,
          };
          const shotOfIt = await page.screenshot({ clip });
          const signs = await person.look(signsOf, at).catch(() => []);
          const picture = pictureIn(shotOfIt);
          const seen = signs.map(({ name: sign, isWords, box }) => ({
            sign,
            isWords,
            strength: contrastIn(
              picture,
              {
                left: Math.max(0, box.left - clip.x),
                top: Math.max(0, box.top - clip.y),
                right: Math.min(clip.width, box.right - clip.x),
                bottom: Math.min(clip.height, box.bottom - clip.y),
              },
              2,
            ),
          }));
          const faint = seen.filter(({ isWords, strength }) => strength < (isWords ? 4.5 : 3));
          count += 1;
          if (faint.length > 0) {
            weak.push(
              view +
                " / " +
                name +
                ": " +
                faint.map(({ sign, strength }) => `${sign} ${strength.toFixed(1)}`).join(", "),
            );
            mkdirSync(pictures, { recursive: true });
            writeFileSync(join(pictures, `${view}-${at}.png`), shotOfIt);
          }
          await page.mouse.move(4, 796);
          await page.mouse.up();
          await page.waitForTimeout(120);
        }
        await shot(`after ${view}`);
      }
      say("B33", weak.length === 0, `${count} controls held; weak: ${weak.join(" | ") || "none"}`);
      assert.deepEqual(run.open, []);
    });
  }

  for (const [look, options] of Object.entries({
    light: {},
    dark: { colorScheme: "dark" },
  } as const)) {
    test(`${kind}: C31, the dots of All tools, ${look}`, limit, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const run = await opened(cleanUp, kind, `c31-${look}`, {
        ...wide,
        ...options,
        deviceScaleFactor: 1,
      });
      const { page, person, shot, say } = run;
      await run.asks("choose");
      await person.sees("Which layout");
      await page.mouse.move(4, 796);
      await page.waitForTimeout(700);
      await shot("all tools");
      const box = await person.look((root): Box | undefined => {
        const one = [...root.querySelectorAll("button")].find(
          (key) => key.checkVisibility() && key.ariaLabel === "All tools",
        );
        const sign = one?.querySelector("svg")?.getBoundingClientRect();
        return sign && { left: sign.left, top: sign.top, right: sign.right, bottom: sign.bottom };
      });
      const strength = box ? contrastIn(pictureIn(await page.screenshot()), box, 1) : 0;
      say("C31", strength >= 3, `contrast ${strength.toFixed(2)}`);
      assert.deepEqual(run.open, []);
    });
  }

  test(`${kind}: C33, the words of the chosen tab in forced colors`, limit, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await opened(cleanUp, kind, "c33", { ...wide, ...forced });
    const { page, person, shot, say } = run;
    await asksHowWide(run, "How wide?");
    await page.keyboard.press("Escape");
    await page.mouse.move(4, 796);
    await page.waitForTimeout(700);
    await shot("tabs");
    const picture = pictureIn(await page.screenshot({ animations: "disabled" }));
    const tabs = await person.look((root) =>
      [...root.querySelectorAll("[role=radio], [role=tab]")]
        .filter((one) => one.checkVisibility() && one.getBoundingClientRect().height < 60)
        .map((one) => {
          const { left, top, right, bottom } = one.getBoundingClientRect();
          const isChosen = one.ariaChecked === "true" || one.ariaSelected === "true";
          return { name: one.textContent.trim(), isChosen, box: { left, top, right, bottom } };
        }),
    );
    const capitals = tabs.map(({ name, isChosen, box }) => {
      const inset = {
        left: box.left + 8,
        right: box.right - 8,
        top: box.top + 5,
        bottom: box.bottom - 5,
      };
      const ground = colorAt(
        picture,
        Math.round((box.left + 6) * 2),
        Math.round(box.top + box.bottom),
      );
      const rows: number[] = [];
      for (let y = Math.round(inset.top * 2); y < inset.bottom * 2; y += 1) {
        for (let x = Math.round(inset.left * 2); x < inset.right * 2; x += 1) {
          if (contrast(colorAt(picture, x, y), ground) > 3) {
            rows.push(y);
            break;
          }
        }
      }
      const upper = (rows[0] ?? 0) / 2;
      const hasTail = /[gjpqy]/.test(name);
      const lower = ((rows.at(-1) ?? 0) + 1) / 2;
      const down = (upper + lower) / 2 - (box.top + box.bottom) / 2;
      return { name, isChosen, hasTail, down };
    });
    const chosen = capitals.filter(({ isChosen, hasTail }) => isChosen && !hasTail);
    say(
      "C33",
      chosen.length > 0 && chosen.every(({ down }) => Math.abs(down) <= 0.75),
      capitals
        .map(({ name, isChosen, down }) => name + (isChosen ? " (chosen) " : " ") + down.toFixed(2))
        .join(", "),
    );
    assert.deepEqual(run.open, []);
  });
}

for (const kind of kinds) {
  test(`${kind}: the tooltips wait`, limit, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await opened(cleanUp, kind, "tooltips", wide);
    const { page, person, shot, say } = run;
    await asksHowWide(run, "How wide?");
    await page.keyboard.press("Escape");
    await page.mouse.move(4, 796);
    await page.waitForTimeout(900);
    const begin = (): Promise<void> =>
      person.look((root) => {
        const from = performance.now();
        const seen: string[] = [];
        let last = "";
        const look = (): void => {
          const says = [...root.querySelectorAll(".tip")]
            .filter(
              (one) =>
                one.matches(":popover-open") && one.checkVisibility({ opacityProperty: true }),
            )
            .flatMap((one) => [...one.children])
            .filter((line) => line.checkVisibility())
            .map((line) => line.textContent)
            .join(": ");
          if (says !== last) {
            last = says;
            seen.push(`${Math.round(performance.now() - from)} ${says || "gone"}`);
          }
          requestAnimationFrame(look);
        };
        look();
        Reflect.set(globalThis, "seenTips", seen);
      });
    const recorded = (): Promise<string[]> =>
      page.evaluate(() => Reflect.get(globalThis, "seenTips"));
    const placeOf = (name: string): Promise<{ x: number; y: number } | undefined> =>
      person.look((root, wanted) => {
        const one = [...root.querySelectorAll("button")].find(
          (key) =>
            key.checkVisibility() && (key.ariaLabel || key.textContent.trim()).startsWith(wanted),
        );
        const box = one?.getBoundingClientRect();
        return box && { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      }, name);
    for (const name of ["Settings", "Sort", "Resolved", "Comments", "Send all"]) {
      const at = await placeOf(name);
      if (!at) {
        say("tooltips", false, `no control ${name}`);
        continue;
      }
      await begin();
      await page.mouse.move(at.x, at.y);
      await page.waitForTimeout(1950);
      await shot(`tooltip of ${name}`);
      await begin();
      await page.mouse.move(4, 796);
      await page.waitForTimeout(700);
      const after = await recorded();
      await page.mouse.move(at.x, at.y);
      await begin();
      await page.mouse.move(4, 796);
      await page.waitForTimeout(700);
      await begin();
      await page.mouse.move(at.x, at.y);
      await page.waitForTimeout(1900);
      const there = await recorded();
      await page.mouse.move(4, 796);
      await page.waitForTimeout(500);
      const first = Number(there[0]?.split(" ")[0] ?? Number.POSITIVE_INFINITY);
      const gone = Number(after.at(-1)?.split(" ")[0] ?? Number.POSITIVE_INFINITY);
      say(
        "tooltips",
        first >= 690 && gone < 250,
        `${name}: there ${JSON.stringify(there)}, left ${JSON.stringify(after)}`,
      );
    }
    assert.deepEqual(run.open, []);
  });

  test(`${kind}: a trial of the page changes the page and not the tool`, limit, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const run = await opened(cleanUp, kind, "trial", wide, "acceptance/plants");
    const { page, person, press, shot, say } = run;
    await run.agent.ask({
      word: "request",
      request: {
        format: "feedback-request",
        version: 1,
        id: "accent-1",
        title: "The color of the buttons",
        purpose: "Two colors for one page.",
        values: {
          main: {
            kind: "choice",
            label: "Color",
            start: "seagreen",
            options: ["seagreen", "crimson"],
            css: "--main",
          },
        },
        steps: [
          {
            id: "main",
            questions: [
              {
                id: "main",
                question: "Which color should the buttons have?",
                kind: "single-select",
                options: [
                  { id: "green", label: "Green", sets: { main: "seagreen" } },
                  { id: "red", label: "Red", sets: { main: "crimson" } },
                ],
              },
            ],
          },
        ],
      },
    } as never);
    await person.sees("Which color");
    await page.waitForTimeout(700);
    const colors = async (): Promise<string[]> => [
      await person.look((root) => {
        const one = [...root.querySelectorAll(".desk button")].find(
          (key) => key.checkVisibility() && /^(Send|Next)/.test(key.textContent.trim()),
        );
        return one ? `${getComputedStyle(one).backgroundColor} ${getComputedStyle(one).color}` : "";
      }),
      await page.locator("#new").evaluate((one) => getComputedStyle(one).backgroundColor),
    ];
    await press("Green");
    await page.waitForTimeout(900);
    await shot("green");
    const green = await colors();
    await press("Red");
    await page.waitForTimeout(900);
    await shot("red");
    const red = await colors();
    say("walk 5", green[0] === red[0] && green[1] !== red[1], JSON.stringify({ green, red }));
    assert.deepEqual(run.open, []);
  });

  for (const [look, options] of Object.entries({ "1280": wide, "390": phone } as const)) {
    test(`${kind}: a request that is answered by a mark and by words, ${look}`, limit, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const run = await opened(cleanUp, kind, `small-form-${look}`, options, "acceptance/plants");
      const { page, person, press, shot, say, write } = run;
      await run.asks("approve");
      await person.sees("Is it good to merge?");
      await page.waitForTimeout(700);
      const places = (): Promise<string[]> =>
        person.look((root) => {
          const desk = root.querySelector(".desk")?.getBoundingClientRect();
          return [...root.querySelectorAll(".desk button")]
            .filter((one) => one.checkVisibility())
            .map((one) => {
              const { left, top } = one.getBoundingClientRect();
              const name = (one.ariaLabel || one.textContent)
                .trim()
                .replaceAll(/\d+/g, "")
                .slice(0, 24);
              return `${name}@${Math.round(left)},${Math.round(top)}`;
            })
            .concat(`height@${Math.round(desk?.height ?? 0)}`);
        });
      const before = await places();
      await shot("asked");
      await marked(run, "#new");
      await write("Wider");
      await press("Add");
      await page.waitForTimeout(900);
      const after = await places();
      await shot("one comment");
      const isMoved = before.filter((one) => !after.includes(one));
      say(
        "first comment moves no control",
        isMoved.length === 0,
        "moved or gone: " +
          (isMoved.join(" | ") || "none") +
          "; new: " +
          after.filter((one) => !before.includes(one)).join(" | "),
      );
      await press("Request changes");
      await page.waitForTimeout(900);
      await shot("changes are asked for after a mark");
      const hasField = await person.look((root) =>
        [...root.querySelectorAll(".desk textarea")].some((one) => one.checkVisibility()),
      );
      await page.keyboard.type("Too large");
      await page.waitForTimeout(400);
      const typed = await person.look((root) =>
        [...root.querySelectorAll<HTMLTextAreaElement>("textarea")]
          .map((one) => one.value)
          .join("|"),
      );
      await shot("typed");
      say(
        "Request changes opens its field after a mark",
        hasField && typed.includes("Too large"),
        `field ${hasField}, typed ${JSON.stringify(typed)}`,
      );
      await press((await run.has("Send")) ? "Send" : "Next").catch(() => undefined);
      await page.waitForTimeout(1200);
      await shot("sent");
      assert.deepEqual(run.open, []);
    });
  }
}
