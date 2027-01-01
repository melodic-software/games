import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import type { Page } from "playwright-core";

import { personAt } from "./person.ts";
import { stageWith, useTool } from "./stage.ts";

const of = (path: string): URL => new URL(`./accepted/${path}`, import.meta.url);
const pack: Record<string, string> = Object.fromEntries(
  readdirSync(of(""), { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile())
    .map((one) => join(one.parentPath, one.name))
    .map((path) => [relative(fileURLToPath(of("")), path), readFileSync(path, "utf8")]),
);
const sizes = [
  [390, 844],
  [1280, 800],
  [2560, 1300],
  [3840, 2000],
] as const;
const shoot = async (page: Page, name: string): Promise<void> => {
  await page.waitForTimeout(500);
  const text = (await page.screenshot()).toString("base64");
  const parts = text.match(/.{1,20000}/g) ?? [];
  for (const [at, part] of parts.entries()) {
    process.stdout.write(`PICTURE ${name} ${at + 1}/${parts.length} ${part}\n`);
  }
};
type Spot = readonly [number, number];
interface Made {
  readonly tool: string;
  readonly at: string;
  readonly path: readonly Spot[];
  readonly words: string;
  readonly files?: readonly string[];
  readonly isSent: boolean;
}
const middle: readonly Spot[] = [[0.5, 0.5]];
const first: readonly Made[] = [
  {
    tool: "Point",
    at: ".primary",
    path: middle,
    words: "Make this larger.",
    files: ["before.png"],
    isSent: true,
  },
  {
    tool: "Point",
    at: "tbody tr:nth-child(2) .tag",
    path: middle,
    words: "This color is hard to read.",
    files: ["contrast.png"],
    isSent: true,
  },
];
const later: readonly Made[] = [
  {
    tool: "Arrow",
    at: "tbody tr:nth-child(4) td:nth-child(2)",
    path: [
      [0.3, 0.5],
      [0.3, -3.1],
    ],
    words: "Move it up here.",
    files: ["layout.png"],
    isSent: false,
  },
  {
    tool: "Point",
    at: "#field",
    path: middle,
    words: "It jumps when I move the mouse.",
    files: ["steps.txt"],
    isSent: true,
  },
  {
    tool: "Pen",
    at: "tbody tr:nth-child(6) td:nth-child(2)",
    path: [
      [0, 0.2],
      [0.2, -0.05],
      [0.5, 0.1],
      [0.55, 0.6],
      [0.3, 0.95],
      [0.02, 0.8],
      [0, 0.2],
    ],
    words: "Too much space around it.",
    isSent: false,
  },
  {
    tool: "Rectangle",
    at: "tbody tr:nth-child(8)",
    path: [
      [0, 0],
      [1, 1],
    ],
    words: "Why is this one so far down?",
    isSent: true,
  },
  {
    tool: "Point",
    at: "h1",
    path: middle,
    words: "The title moves when the page loads.",
    isSent: true,
  },
  {
    tool: "Point",
    at: ".top .ghost",
    path: middle,
    words: "Nobody finds this.",
    files: ["before.png"],
    isSent: true,
  },
  {
    tool: "Point",
    at: ".bar .second:last-of-type",
    path: middle,
    words: "Remove it?",
    isSent: true,
  },
];
const talk: readonly (readonly [string, string])[] = [
  [
    "Its contrast is 2.9. For small text 4.5 is the least. Darker, or larger?",
    "Darker. But it should stay in the same family.",
  ],
  [
    "Two ways: the same color darker, or the color of the title.",
    "The first. How does it look on a dark page?",
  ],
  ["There it needs a lighter one. I measured five.", "Color 3 looks tired. Color 4?"],
  ["Color 4 has 5.2 on white and 6.0 on dark. It works on both.", "Good. Then use it everywhere."],
  ["It is used in 11 places. In three of them it lies on a picture.", "Show me those three."],
  [
    "Here is the first. The other two look the same.",
    "Leave the pictures as they are, and change the rest.",
  ],
  [
    "Changed in 8 places. The names of the colors are in the file. Should the old name stay as well?",
    "",
  ],
];
const drawn = (page: Page): Promise<Record<string, string>> =>
  page.evaluate(() => {
    const draw = (
      size: readonly [number, number],
      paint: (pen: CanvasRenderingContext2D, width: number, height: number) => void,
    ): string => {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = size;
      const pen = canvas.getContext("2d");
      if (pen) {
        paint(pen, ...size);
      }
      return canvas.toDataURL("image/png").split(",")[1] ?? "";
    };
    return {
      "before.png": draw([640, 400], (pen, width, height) => {
        pen.fillStyle = "#e9edf5";
        pen.fillRect(0, 0, width, height);
        pen.fillStyle = "#7ea0e8";
        pen.beginPath();
        pen.roundRect(width * 0.2, height * 0.32, width * 0.6, height * 0.36, 14);
        pen.fill();
        pen.fillStyle = "#ffffff";
        pen.font = "600 34px sans-serif";
        pen.textAlign = "center";
        pen.textBaseline = "middle";
        pen.fillText("New", width / 2, height / 2);
      }),
      "contrast.png": draw([720, 420], (pen, width, height) => {
        pen.fillStyle = "#ffffff";
        pen.fillRect(0, 0, width, height);
        pen.font = "22px sans-serif";
        for (const [at, value] of [2.9, 3.4, 4.6, 5.2, 7.1].entries()) {
          const top = 40 + at * 74;
          pen.fillStyle = value < 4.5 ? "#c8401f" : "#0f7a45";
          pen.fillRect(150, top, value * 58, 44);
          pen.fillStyle = "#1d1d20";
          pen.fillText(`Color ${at + 1}`, 24, top + 30);
          pen.fillText(value.toFixed(1), 160 + value * 58, top + 30);
        }
      }),
      "layout.png": draw([640, 390], (pen, width, height) => {
        pen.fillStyle = "#f4f4f5";
        pen.fillRect(0, 0, width, height);
        pen.strokeStyle = "#4a4a52";
        pen.lineWidth = 4;
        for (const [x, y, w, h] of [
          [40, 40, 560, 60],
          [40, 130, 260, 220],
          [340, 130, 260, 220],
        ] as const) {
          pen.strokeRect(x, y, w, h);
        }
      }),
    };
  });

for (const scheme of ["light", "dark"] as const) {
  test(`our tool, ${scheme}`, { timeout: 400_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, ask } = await stageWith(cleanUp, pack[`page/${scheme}.html`] ?? "");
    await page.setViewportSize({ width: 1280, height: 1100 });
    const person = await personAt(page);
    const pictures = await drawn(page);
    const contentOf = (name: string) =>
      name === "steps.txt"
        ? {
            name,
            mimeType: "text/plain",
            buffer: Buffer.from(
              "1 Open the page\n2 Move the mouse over it twice\n3 It jumps by 4 px",
            ),
          }
        : { name, mimeType: "image/png", buffer: Buffer.from(pictures[name] ?? "", "base64") };
    const finish = async (files: readonly string[] | undefined, isSent: boolean): Promise<void> => {
      if (files) {
        const chooser = page.waitForEvent("filechooser");
        await person.press("Add files");
        await (await chooser).setFiles(files.map(contentOf));
        await person.seesKey(`Open ${files[0]}`);
        await person.seesNoLonger("Saving file");
        await person.goToKey("Comment");
      }
      await page.keyboard.press(isSent ? "Control+Enter" : "Enter");
      await person.seesNoLonger("Send now");
    };
    const take = async (): Promise<void> => {
      const [batch] = (await ask({ word: "listen" })).batches;
      await ask({ word: "ack", batch: batch.id });
    };
    const reply = (
      comment: string,
      status: "declined" | "done" | "in-progress" | "question",
      text: string,
    ) => ask({ word: "reply", replies: [{ comment, status, text }] });
    const make = async ({ tool, at, path, words, files, isSent }: Made): Promise<void> => {
      const box = await page.locator(at).first().boundingBox();
      assert.ok(box, at);
      const spots = path.map(([x, y]) => ({ x: box.x + x * box.width, y: box.y + y * box.height }));
      await useTool(page, person, tool);
      await person.mayMark();
      const [start, ...rest] = spots;
      assert.ok(start);
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      for (const { x, y } of rest) {
        await page.mouse.move(x, y, { steps: 4 });
      }
      await page.mouse.up();
      await person.sees("Send now");
      await page.waitForTimeout(200);
      await person.write(words);
      await finish(files, isSent);
      if (isSent) {
        await take();
      }
    };
    for (const one of first) {
      await make(one);
    }
    for (const [answer, words] of talk) {
      await reply("c2", "question", answer);
      if (words) {
        await person.press("2");
        await person.sees(answer);
        await person.write(words);
        await page.keyboard.press("Control+Enter");
        await person.seesNoLonger("Send now");
        await take();
      }
    }
    for (const one of later) {
      await make(one);
    }
    await person.press("Whole page");
    await person.write("The whole page feels slow.");
    await finish(undefined, true);
    await take();
    await reply("c4", "question", "Only the first time, or each time?");
    await reply("c7", "done", "It keeps its width now.");
    await reply("c8", "done", "It has a border now.");
    await reply("c9", "declined", "It was used twice this month, so it stays for now.");
    await reply("c10", "done", "It loads in 0.4 s now, before 1.9 s.");
    await reply("c1", "in-progress", "Changing the size");
    await ask({
      word: "callouts",
      callouts: [
        { selector: "h1", text: "The title keeps its width now." },
        { selector: ".bar .second:last-of-type", text: "Is this still needed?" },
      ],
    });

    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await person.press("Collapse");
      await shoot(page, `${scheme}-${width}-0-small-ours`);
      await person.press("Expand");
      await shoot(page, `${scheme}-${width}-1-panel-ours`);
      await person.press("Settings");
      await shoot(page, `${scheme}-${width}-2-menu-ours`);
      await person.look((root) => {
        for (const one of root.querySelectorAll(
          ".collapsible, .settings:not([hidden]) > .settings-body",
        )) {
          one.scrollTo({ top: 99_999 });
        }
      });
      await shoot(page, `${scheme}-${width}-2-menu-end-ours`);
      await person.press("Themes");
      await shoot(page, `${scheme}-${width}-3-themes-ours`);
      await person.pressByKeyboard("Customize theme");
      await shoot(page, `${scheme}-${width}-4-editor-ours`);
      await person.pressByKeyboard("Compare");
      await shoot(page, `${scheme}-${width}-5-compare-ours`);
      await person.pressByKeyboard("Compare");
      await person.pressByKeyboard("Customize theme");
      await page.keyboard.press("Escape");
      if (width === 1280 || width === 390) {
        await page.emulateMedia({ forcedColors: "active", colorScheme: scheme });
        await person.press("Settings");
        await shoot(page, `${scheme}-${width}-6-forced-menu-ours`);
        await person.press("Themes");
        await shoot(page, `${scheme}-${width}-7-forced-themes-ours`);
        await person.pressByKeyboard("Customize theme");
        await person.pressByKeyboard("Compare");
        await shoot(page, `${scheme}-${width}-8-forced-editor-ours`);
        await person.pressByKeyboard("Compare");
        await person.pressByKeyboard("Customize theme");
        await page.keyboard.press("Escape");
        await page.emulateMedia({ forcedColors: null, colorScheme: null });
      }
    }
  });
}
