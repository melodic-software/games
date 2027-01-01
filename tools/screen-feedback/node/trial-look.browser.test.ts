import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { type Person, personAt } from "./fixtures/person.ts";
import { stageWith, useTool } from "./fixtures/stage.ts";

const rows = ["Harbor", "Northgate", "Quarry", "Mill", "Foundry"]
  .map((one) => `<tr><td>${one}</td><td>2.1 kg</td><td>Late</td></tr>`)
  .join("");
const orders = `<style>body{font:15px sans-serif;margin:24px}td{padding:8px 60px 8px 0}</style><h1>Orders</h1><button>New order</button><table>${rows}</table>`;
const said = [
  ["h1", "This color is hard to read"],
  ["button", "Make this larger, and leave the pictures as they are when the window is small"],
  ["td", "Move it up"],
  ["tr:last-child td", "It jumps when I move the mouse"],
] as const;
const folder = process.env.TRIAL_PICTURES ?? "/tmp/trial-pictures";
const shoot = async (page: Page, name: string): Promise<void> => {
  await page.mouse.move(2, 2);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${folder}/${name}.png` });
};

async function commentOn(page: Page, person: Person, selector: string, words: string) {
  const box = await page.locator(selector).first().boundingBox();
  assert.ok(box, selector);
  await useTool(page, person, "Point");
  await person.mark(box.x + 6, box.y + 6);
  await person.write(words);
  await page.keyboard.press("Enter");
  await person.seesNoLonger("Send now");
  await page.keyboard.press("Escape");
  await person.isOff("Point");
}

const shootFile = async (page: Page, person: Person): Promise<void> => {
  await person.press("Whole page");
  const chooser = page.waitForEvent("filechooser");
  await person.press("Add files");
  const csv = {
    name: "measures.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("place,kg\nHarbor,2.1\nMill,2.4\n"),
  };
  const png = { name: "orders.png", mimeType: "image/png", buffer: await page.screenshot() };
  await (await chooser).setFiles([png, csv]);
  await person.seesKey("Open measures.csv");
  await shoot(page, "field-with-files");
  await person.press("Open orders.png");
  await shoot(page, "file-picture");
  await person.press("Next file");
  await shoot(page, "file-text");
  await page.setViewportSize({ width: 390, height: 844 });
  await shoot(page, "390-file-text");
  await page.keyboard.press("Escape");
  await person.goToKey("Comment");
  await person.write("See these");
  await person.seesNoLonger("Saving file");
  await page.keyboard.press("Enter");
  await person.seesNoLonger("Send now");
};
const shootZones = async (
  page: Page,
  person: Person,
  ask: (request: { word: "set"; scope: "user"; name: string; value: unknown }) => Promise<unknown>,
): Promise<void> => {
  for (const place of ["left", "bottom"] as const) {
    await ask({ word: "set", scope: "user", name: "windows.panel", value: { place } });
    await page.waitForTimeout(500);
    await shoot(page, `zones-${place}-list`);
    await person.press("1");
    await page.waitForTimeout(500);
    await shoot(page, `zones-${place}`);
    await page.keyboard.press("Escape");
  }
  await person.press("Fold Files");
  await person.press("Fold Comments");
  await shoot(page, "zones-bottom-folded");
  await person.press("Unfold Comments");
  await person.press("Unfold Files");
  await ask({
    word: "set",
    scope: "user",
    name: "windows.panel",
    value: { place: "bottom-right" },
  });
  await page.waitForTimeout(500);
};

test("look", { timeout: 200_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, ask } = await stageWith(cleanUp, orders);
  const person = await personAt(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  const [first, second, third, last] = said;
  for (const [selector, words] of [first, second, third]) {
    await commentOn(page, person, selector, words);
  }
  await person.press("Send all");
  await person.seesNoKey("Send all");
  await commentOn(page, person, ...last);
  const [{ id }] = (await ask({ word: "listen" })).batches;
  await ask({ word: "ack", batch: id });
  await ask({
    word: "reply",
    replies: [
      {
        comment: "c1",
        status: "question",
        text: "Changed in 8 places. Should the old name stay as well, or can it go with all its uses?",
      },
      { comment: "c2", status: "in-progress", text: "Changing the size" },
    ],
  });
  await shoot(page, "1280-corner");
  await person.press("Sort");
  await shoot(page, "sort");
  await page.keyboard.press("Escape");
  await person.press("Other shapes");
  await shoot(page, "shapes");
  await page.keyboard.press("Escape");
  await person.press("1");
  await shoot(page, "1280-conversation");
  await person.press("Close");
  await person.press("4");
  await shoot(page, "1280-unsent");
  await person.press("Close");
  await person.press("Fold");
  const hoverKey = async (selector: string): Promise<void> => {
    const at = await person.look((root) => {
      const all = [...root.querySelectorAll(".open-not-sent, .menu-row")];
      return all.map((one) => {
        const { x, y, width, height } = one.getBoundingClientRect();
        return { kind: one.className, x: x + width / 2, y: y + height / 2 };
      });
    });
    const found = at.find(({ kind, x }) => kind.includes(selector) && x > 0);
    assert.ok(found);
    await page.mouse.move(found.x, found.y, { steps: 3 });
    await page.waitForTimeout(700);
  };
  await hoverKey("open-not-sent");
  await shoot(page, "1280-small-unsent");
  await person.press("Unfold");
  await person.press("Sort");
  await hoverKey("menu-row");
  await shoot(page, "sort-explained");
  await page.keyboard.press("Escape");
  await person.press("Place");
  await hoverKey("menu-row");
  await shoot(page, "place-explained");
  await page.keyboard.press("Escape");
  await person.press("Settings");
  await shoot(page, "settings");
  await page.keyboard.press("Escape");
  await person.goToKey("Point");
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(700);
  await shoot(page, "tooltip-by-key");
  await person.press("Sort");
  await page.keyboard.press("Escape");
  for (const place of ["Left side", "Bottom side", "Top left", "Loose", "Bottom right"]) {
    await person.press("Place");
    await person.press(place);
    await shoot(page, `1280-${place.toLowerCase().replace(" ", "-")}`);
  }
  for (const [width, height] of [
    [390, 844],
    [2560, 1300],
    [3840, 2000],
  ] as const) {
    await page.setViewportSize({ width, height });
    await shoot(page, String(width));
    await person.press("1");
    await shoot(page, `${width}-conversation`);
    await person.press("Close");
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await shootFile(page, person);
  await page.setViewportSize({ width: 1280, height: 800 });
  await person.press("Fold");
  await shoot(page, "1280-folded");
  await person.press("Unfold");
  await person.press("Files");
  await shoot(page, "1280-files");
  await shootZones(page, person, ask);
  assert.equal((await ask({ word: "comments" })).comments.length, 3);
});
const accepted =
  '<style>*{box-sizing:border-box}body{margin:0;background:#f6f8fb;color:#17202e;font:15px/1.5 Inter,system-ui,sans-serif}a{color:#2563eb;text-decoration:none}.top{display:flex;align-items:center;gap:24px;padding:12px 24px;background:#fff;border-bottom:1px solid #dbe2ec}.top nav{display:flex;gap:18px;flex:1}.top nav a{color:#5b6b82}.top nav a.on{color:#17202e;font-weight:600}main{max-width:980px;margin:24px auto;padding:0 20px;display:grid;gap:18px}.card{background:#fff;border:1px solid #dbe2ec;border-radius:12px;padding:20px}.head{display:flex;justify-content:space-between;align-items:center}h1{margin:0;font-size:1.6em}.soft{margin:0;color:#5b6b82}button{font:inherit;border-radius:8px;padding:8px 16px;cursor:pointer}.primary{background:#2563eb;color:#fff;border:1px solid #2563eb;font-weight:600}.second,.ghost{background:transparent;color:#17202e;border:1px solid #dbe2ec}.bar{display:flex;gap:8px;margin-bottom:12px}input{flex:1;min-width:0;font:inherit;color:inherit;background:#f6f8fb;border:1px solid #dbe2ec;border-radius:8px;padding:8px 12px}table{width:100%;border-collapse:collapse}th,td{text-align:start;padding:8px 6px;border-top:1px solid #dbe2ec}th{color:#5b6b82;font-weight:500;border-top:0}.tag{padding:2px 8px;border-radius:99px;border:1px solid #dbe2ec;font-size:.85em}@media(max-width:600px){.top nav{display:none}main{padding:0 10px;margin:12px auto}.bar,.head{flex-wrap:wrap;gap:8px}input{flex-basis:100%}th:nth-child(3),td:nth-child(3){display:none}}</style><header class="top"><b class="brand">Quayside</b><nav><a class="on" href="#">Orders</a><a href="#">Stock</a><a href="#">Reports</a></nav><button class="ghost">Help</button></header><main><section class="card head"><div><h1>Orders</h1><p class="soft">24 open, 3 late</p></div><button id="thing" class="primary">New order</button></section><section class="card"><div class="bar"><input id="field" placeholder="Search orders"><button class="second">Filter</button><button class="second">Export</button></div><table><thead><tr><th>Order</th><th>Site</th><th>Weight</th><th>State</th></tr></thead><tbody><tr><td><a href="#">QD-1040</a></td><td>Harbor</td><td>0.8 kg</td><td><span class="tag">Open</span></td></tr><tr><td><a href="#">QD-1041</a></td><td>Northgate</td><td>2.1 kg</td><td><span class="tag">Late</span></td></tr><tr><td><a href="#">QD-1042</a></td><td>Quarry</td><td>3.4 kg</td><td><span class="tag">Packed</span></td></tr><tr><td><a href="#">QD-1043</a></td><td>Mill</td><td>4.7 kg</td><td><span class="tag">Open</span></td></tr><tr><td><a href="#">QD-1044</a></td><td>Foundry</td><td>6.0 kg</td><td><span class="tag">Late</span></td></tr><tr><td><a href="#">QD-1045</a></td><td>Orchard</td><td>7.3 kg</td><td><span class="tag">Packed</span></td></tr><tr><td><a href="#">QD-1046</a></td><td>Station</td><td>8.6 kg</td><td><span class="tag">Open</span></td></tr><tr><td><a href="#">QD-1047</a></td><td>Chapel</td><td>9.9 kg</td><td><span class="tag">Late</span></td></tr><tr><td><a href="#">QD-1048</a></td><td>Harbor</td><td>11.2 kg</td><td><span class="tag">Packed</span></td></tr></tbody></table></section></main>';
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

test("the accepted page with its comments", { timeout: 300_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, ask } = await stageWith(cleanUp, accepted);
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
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
    [2560, 1300],
    [3840, 2000],
  ] as const) {
    await page.setViewportSize({ width, height });
    await shoot(page, `owner-${width}-open`);
    await person.press("New");
    await shoot(page, `owner-${width}-new`);
    await person.press("Settings");
    await person.sees("Width");
    await shoot(page, `owner-${width}-settings`);
    await person.press("Settings");
    await person.press("Fold");
    await page.mouse.move(5, 5);
    await page.waitForTimeout(600);
    await shoot(page, `owner-${width}-small`);
    await person.press("Unfold");
    await person.press("Open");
    await person.press("2");
    await shoot(page, `owner-${width}-conversation`);
    await person.press("Close");
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const place of ["left", "bottom"]) {
    await ask({ word: "set", scope: "user", name: "windows.panel", value: { place } });
    await page.waitForTimeout(500);
    await shoot(page, `owner-side-${place}-list`);
    await person.press("2");
    await page.waitForTimeout(500);
    await shoot(page, `owner-side-${place}`);
    await person.press("Close");
  }
});

for (const width of [1280, 390]) {
  test(`what the acceptance test found, at ${width}`, { timeout: 100_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, ask } = await stageWith(cleanUp, orders, width);
    const person = await personAt(page);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
    const box = await page.locator("table").boundingBox();
    assert.ok(box);
    await useTool(page, person, "Pen");
    await page.mouse.move(box.x + 4, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y + 60);
    await page.mouse.move(box.x + 180, box.y + 120);
    await page.mouse.up();
    await person.sees("Add");
    await shoot(page, `found-${width}-long-name`);
    await person.write("x".repeat(288));
    await shoot(page, `found-${width}-long-word`);
    const chooser = page.waitForEvent("filechooser");
    await person.press("Add files");
    const buffer = await page.screenshot();
    await (await chooser).setFiles([{ name: "page.png", mimeType: "image/png", buffer }]);
    await person.seesKey("Open page.png");
    await shoot(page, `found-${width}-with-picture`);
    await person.look((root) => {
      const desk = root.querySelector<HTMLElement>(".desk");
      const told: string[] = [];
      Reflect.set(globalThis, "told", told);
      if (desk) {
        desk.toggleAttribute = (name: string, isOn?: boolean): boolean => {
          if (name === "data-folded") {
            const from = (new Error().stack ?? "").split("\n").slice(2, 8).join(" | ");
            told.push(`${Math.round(performance.now())} ${name} ${isOn} ${from}`);
          }
          return Element.prototype.toggleAttribute.call(desk, name, isOn);
        };
      }
      for (const type of ["pointerdown", "pointerup", "click"]) {
        root.addEventListener(
          type,
          ({ target }) =>
            told.push(
              `${Math.round(performance.now())} ${type} ${(target as HTMLElement).ariaLabel ?? (target as HTMLElement).className}`,
            ),
          true,
        );
      }
    });
    await person.press("Send now");
    await person.seesNoLonger("Send now");
    const [{ id }] = (await ask({ word: "listen" })).batches;
    await ask({ word: "ack", batch: id });
    await person.press("Settings");
    await shoot(page, `found-${width}-settings`);
    const told = await person.look(() => Reflect.get(globalThis, "told"));
    writeFileSync(`${folder}/told-${width}.json`, JSON.stringify(told, undefined, 1));
    await person.press("Clear history");
    await shoot(page, `found-${width}-question`);
    await page.keyboard.press("Escape");
    await person.press("Settings");
    if (width < 480) {
      await person.press("Unfold");
    }
    await person.press("1");
    await person.press("Withdraw");
    await shoot(page, `found-${width}-withdrawn`);
  });
}

test("why no tool comes", { timeout: 60_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const cards = `<h1>Bays</h1><section id="bays"><p id="north">North</p><p id="south">South</p></section>`;
  const { page } = await stageWith(cleanUp, cards);
  const person = await personAt(page);
  const at = async (selector: string) => {
    const box = await page.locator(selector).boundingBox();
    assert.ok(box);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const [north, south, title] = [await at("#north"), await at("#south"), await at("h1")];
  const told: unknown[] = [];
  const tell = async (step: string): Promise<void> => {
    await page.waitForTimeout(400);
    told.push([
      step,
      await page.evaluate(() => [
        getComputedStyle(document.body).cursor,
        String(getSelection()),
        document.activeElement?.localName,
      ]),
      await person.look((root) =>
        [...root.querySelectorAll('[aria-pressed="true"], .editor h2, .desk')]
          .filter((one) => one.checkVisibility())
          .map(
            (one) =>
              `${one.ariaLabel ?? one.textContent} ${Math.round(one.getBoundingClientRect().y)}`,
          ),
      ),
    ]);
    await shoot(page, `why-${told.length}`);
  };
  await person.press("Point");
  await tell("Point");
  await page.mouse.move(north.x, north.y);
  await page.mouse.down();
  await page.mouse.move(south.x + 90, south.y);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await tell("drag given up");
  await person.mark(north.x, north.y);
  await person.sees("North");
  await person.write("Same width");
  await person.press("Mark");
  await tell("Mark");
  await person.write(", please");
  await person.mark(south.x, south.y);
  await person.sees("North and 1 more");
  await tell("second mark");
  await person.press("Point");
  await tell("Point again");
  await page.keyboard.down("Shift");
  await person.mark(title.x, title.y);
  await page.keyboard.up("Shift");
  await tell("third mark");
  writeFileSync(`${folder}/why.json`, JSON.stringify(told, undefined, 1));
});
