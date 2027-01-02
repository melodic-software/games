import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { type TestContext } from "node:test";

import { onScreen, type Page } from "@melodic-software/browser-fixtures";
import { ringFaults } from "@melodic-software/browser-fixtures/focus-ring.ts";
import { offMiddle } from "@melodic-software/browser-fixtures/ink.ts";

import type { WritingBox } from "./index.ts";

const { inBrowser, openPage } = await onScreen(import.meta.dirname);

const openBox = (t: TestContext, scale?: number): Promise<Page> =>
  openPage(t, { width: 500, height: 400, scale, page: "fixtures/failed-send.html" });
const fieldOf = (page: Page) => page.getByRole("textbox", { name: "Your idea" });
const keyOf = (page: Page) => page.getByRole("button", { name: "Send" });
const picturesOf = (page: Page) => page.getByRole("button", { name: "Leave this picture out" });

const give = (page: Page, how: "drop" | "paste", kind = "image/png"): Promise<boolean> =>
  fieldOf(page).evaluate(
    async (field, [way, type]) => {
      const canvas = document.createElement("canvas");
      canvas.getContext("2d")?.fillRect(0, 0, 20, 20);
      const blob = await new Promise<Blob | null>((done) => {
        canvas.toBlob(done);
      });
      const transfer = new DataTransfer();
      transfer.items.add(new File([blob ?? ""], "a", { type }));
      const about = { bubbles: true, composed: true, cancelable: true };
      const event =
        way === "drop"
          ? new DragEvent("drop", { ...about, dataTransfer: transfer })
          : new ClipboardEvent("paste", { ...about, clipboardData: transfer });
      field.dispatchEvent(event);
      return event.defaultPrevented;
    },
    [how, kind] as const,
  );

test("a disposed writing box stops handling pasted files", inBrowser, async (t) => {
  const page = await openBox(t);
  assert.equal(await give(page, "paste"), true);
  await page.evaluate("box.dispose()");
  assert.equal(await give(page, "paste"), false);
});

test("When sending failed, the words and pictures were gone.", inBrowser, async (t) => {
  const page = await openBox(t);
  const field = fieldOf(page);
  const pictures = picturesOf(page);
  assert.equal(await field.inputValue(), "Half a");
  await field.fill("Half a table");

  await give(page, "paste");
  await give(page, "drop");
  await pictures.nth(1).waitFor();
  await give(page, "drop");
  await page.getByText("At most 2 pictures fit here.").waitFor();
  await pictures.first().click();
  await give(page, "drop", "text/plain");
  await page.getByText("Only pictures can go with it.").waitFor();
  assert.equal(await pictures.count(), 1);

  await field.press("Enter");
  await page.getByText("The line is broken.").waitFor();
  await page.evaluate("box.putPictures([...box.pictures])");
  assert.ok(await page.getByText("The line is broken.").isVisible());
  assert.equal(await field.inputValue(), "Half a table");
  assert.equal(await pictures.count(), 1);
  await keyOf(page).click();
  await pictures.waitFor({ state: "detached" });
  assert.equal(await field.inputValue(), "");
  assert.equal(await page.evaluate("kept()"), "");
  assert.deepEqual(await page.evaluate("sent"), Array(2).fill("Half a table + image/webp"));

  await field.fill("a".repeat(41));
  await field.press("Enter");
  await page.getByText("Too long by 1, at most 40 characters.").waitFor();
  assert.equal(await page.evaluate("sent.length"), 2, "what is too long is not sent");
});

const takePicture = (page: Page, name: string, type: string, base64: string): Promise<void> =>
  page.evaluate(
    ([name, type, base64]) => {
      const { takeFiles }: WritingBox = Reflect.get(globalThis, "box");
      const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
      takeFiles([new File([bytes], name, { type })]);
    },
    [name, type, base64] as const,
  );
const redIn = (ending: string, before = "."): string =>
  readFileSync(join(import.meta.dirname, "fixtures", `red${before}${ending}`), "base64");
const drawingAsking = (address: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="6" onload="top.hasRun = true">
  <script>top.hasRun = true;</script>
  <image href="${address}" width="8" height="6"/><rect width="8" height="6" fill="red"/></svg>`;

test(
  "a box for pictures takes every format that the browser can read, and draws it anew",
  inBrowser,
  async (t) => {
    const page = await openBox(t);
    const asked: string[] = [];
    page.on("request", (request) => asked.push(request.url()));
    const drawing = drawingAsking(new URL("/loaded.png", page.url()).href);
    for (const [name, type, content] of [
      ["a.avif", "image/avif", redIn("avif")],
      ["a.bmp", "image/bmp", redIn("bmp")],
      ["a.gif", "image/gif", redIn("gif")],
      ["a.svg", "image/svg+xml", btoa(drawing)],
      ["no-type.avif", "", redIn("avif")],
    ] as const) {
      await takePicture(page, name, type, content);
      await page.waitForFunction("box.pictures.length === 1");
      const [kind, color] = await page.evaluate(async () => {
        const { pictures, putPictures }: WritingBox = Reflect.get(globalThis, "box");
        const [picture = new Blob()] = pictures;
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d");
        context?.drawImage(await createImageBitmap(picture), 0, 0);
        putPictures([]);
        return [picture.type, [...(context?.getImageData(4, 3, 1, 1).data ?? [])]] as const;
      });
      assert.equal(kind, "image/webp", name);
      const [red = 0, green = 255, blue = 255] = color;
      assert.ok(red > 200 && green < 40 && blue < 40, `${name} is ${color}`);
    }
    assert.equal(await page.evaluate("globalThis.hasRun"), undefined, "no script of an SVG runs");
    assert.deepEqual(
      asked.filter((url) => url.endsWith("loaded.png")),
      [],
    );
  },
);

test("A drawing larger than any canvas was refused.", inBrowser, async (t) => {
  const page = await openBox(t);
  const large = `<svg xmlns="http://www.w3.org/2000/svg" width="40000" height="20000"><rect width="40000" height="20000" fill="red"/></svg>`;
  await takePicture(page, "map.svg", "image/svg+xml", btoa(large));
  await page.waitForFunction("box.pictures.length === 1");
  const seen = await page.evaluate(async () => {
    const { pictures }: WritingBox = Reflect.get(globalThis, "box");
    const drawn = await createImageBitmap(pictures[0] ?? new Blob());
    const canvas = new OffscreenCanvas(drawn.width, drawn.height);
    const context = canvas.getContext("2d");
    context?.drawImage(drawn, 0, 0);
    const [red = 0, green = 255] = context?.getImageData(50, 25, 1, 1).data ?? [];
    return [drawn.width, drawn.height, red > 200 && green < 40];
  });
  assert.deepEqual(seen, [100, 50, true]);
});

const textOfFirst = (page: Page): Promise<string> =>
  page.evaluate(async () => {
    const { pictures }: WritingBox = Reflect.get(globalThis, "box");
    return new TextDecoder("latin1").decode(await pictures[0]?.arrayBuffer());
  });

const inventedPlace = [
  "Exif\0\0MM\0*\0\0\0\b",
  "\0\x01\x88\x25\0\x04\0\0\0\x01\0\0\0\x1a\0\0\0\0",
  "\0\x02\0\x01\0\x02\0\0\0\x02N\0\0\0\0\x02\0\x05\0\0\0\x03\0\0\x008\0\0\0\0",
  "\0\0\x000\0\0\0\x01\0\0\x003\0\0\0\x01\0\0\0\x1e\0\0\0\x01",
].join("");
function withPlace(photo: string): string {
  const [all, place] = [Buffer.from(photo, "base64"), Buffer.from(inventedPlace, "latin1")];
  const head = Buffer.from([0xff, 0xe1, 0, place.length + 2]);
  return Buffer.concat([all.subarray(0, 2), head, place, all.subarray(2)]).toString("base64");
}

test("the place of a photo does not go with it", inBrowser, async (t) => {
  const page = await openBox(t);
  const photo = withPlace(redIn("jpeg"));
  assert.match(atob(photo), /Exif/);
  await takePicture(page, "photo.jpeg", "image/jpeg", photo);
  await page.waitForFunction("box.pictures.length === 1");
  assert.match(await textOfFirst(page), /^RIFF.{4}WEBP/s);
  assert.doesNotMatch(await textOfFirst(page), /exif|xmp/i);
});

test("a picture that could give away its place unseen is refused", inBrowser, async (t) => {
  const page = await openBox(t);
  await takePicture(page, "scan.tiff", "image/tiff", redIn("tiff"));
  await page
    .getByText("Not added: scan.tiff. This browser cannot remove location data from it")
    .waitFor();
  await takePicture(page, "Photo.HEIC", "", btoa("\0\0\0\x18ftypheic\0\0\0\0mif1heic"));
  await page
    .getByText("Not added: Photo.HEIC. This browser cannot remove location data from it")
    .waitFor();
  assert.equal(await picturesOf(page).count(), 0);
});

test("the person hears that a moving picture stands still", inBrowser, async (t) => {
  const page = await openBox(t);
  for (const ending of ["gif", "webp"]) {
    await takePicture(page, `dance.${ending}`, `image/${ending}`, redIn(`to-blue.${ending}`, "-"));
    await page.getByText(`Only the first frame of dance.${ending} is added.`).waitFor();
  }
  assert.equal(await picturesOf(page).count(), 2);
  await page.evaluate("box.putPictures([])");
  await page.evaluate((base64) => {
    const { takeFiles }: WritingBox = Reflect.get(globalThis, "box");
    const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
    const still = new File([bytes], "still.gif", { type: "image/gif" });
    takeFiles([still, new File(["a"], "note.txt", { type: "text/plain" })]);
  }, redIn("gif"));
  await page.getByText("Only pictures can go with it.").waitFor();
  assert.equal((await seenOf(page)).told, "Only pictures can go with it.");
  assert.equal(await picturesOf(page).count(), 1);
});

test("A file that went while it was read kept every later one out.", inBrowser, async (t) => {
  const page = await openBox(t);
  await page.evaluate((base64) => {
    const { takeFiles }: WritingBox = Reflect.get(globalThis, "box");
    const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
    const [gone, next] = ["gone.gif", "next.gif"].map(
      (name) => new File([bytes], name, { type: "image/gif" }),
    );
    if (gone && next) {
      gone.slice = () => {
        throw new DOMException("The file is gone.", "NotReadableError");
      };
      takeFiles([gone, next]);
    }
  }, redIn("gif"));
  await picturesOf(page).nth(1).waitFor();
  assert.equal(await picturesOf(page).count(), 2);
});

test("Every picture that could be opened was called by its type.", inBrowser, async (t) => {
  const page = await openBox(t);
  await page.evaluate(async () => {
    const { openWritingBox }: typeof import("./index.ts") = await import(
      `${location.origin}/index.ts`
    );
    const box = openWritingBox({
      name: "Your note",
      letters: 40,
      pictures: { most: 2, mostBytes: 300_000, longestSide: 100 },
      openPicture: () => undefined,
    });
    document.body.append(box.node);
    Object.assign(globalThis, { box });
  });
  await takePicture(page, "lamp.gif", "image/gif", redIn("gif"));
  const key = page.locator(".writing-open");
  await key.waitFor();
  assert.equal(await key.getAttribute("aria-label"), "Open lamp.gif");
});

test("a box for files without limits takes many and large ones", inBrowser, async (t) => {
  const page = await openBox(t);
  await page.evaluate(async () => {
    const { openWritingBox }: typeof import("./index.ts") = await import(
      `${location.origin}/index.ts`
    );
    const box = openWritingBox({ name: "Your note", letters: 40, pictures: {} });
    Object.assign(globalThis, { box });
    const many = Array.from({ length: 40 }, (_, at) => new File(["a"], `${at}.txt`));
    box.takeFiles([...many, new File([new Uint8Array(60_000_000)], "large.bin")]);
  });
  await page.waitForFunction("box.pictures.length === 41");
  assert.equal((await seenOf(page)).told, "");
});

test("Many photos were all decoded at the same time.", inBrowser, async (t) => {
  const page = await openBox(t);
  await page.evaluate(async () => {
    const { openWritingBox }: typeof import("./index.ts") = await import(
      `${location.origin}/index.ts`
    );
    const decode = globalThis.createImageBitmap;
    const seen = { open: 0, most: 0, done: 0 };
    globalThis.createImageBitmap = async (image: ImageBitmapSource) => {
      seen.open += 1;
      seen.most = Math.max(seen.most, seen.open);
      try {
        const drawn = await decode(image);
        await new Promise((resolve) => setTimeout(resolve, 10));
        return drawn;
      } finally {
        seen.open -= 1;
        seen.done += 1;
      }
    };
    const canvas = new OffscreenCanvas(20, 20);
    canvas.getContext("2d")?.fillRect(0, 0, 20, 20);
    const photo = await canvas.convertToBlob();
    const box = openWritingBox({ name: "Your note", letters: 40, pictures: {} });
    Object.assign(globalThis, { seen });
    box.takeFiles(
      Array.from({ length: 6 }, (_, at) => new File([photo], `${at}.png`, { type: "image/png" })),
    );
  });
  await page.waitForFunction("seen.done === 6");
  assert.equal(await page.evaluate("seen.most"), 1);
});

test("a page gives the keys for pictures its own words and mark", inBrowser, async (t) => {
  const page = await openBox(t);
  await page.evaluate(async () => {
    const { openScreen } = await import(`${location.origin}/@id/@melodic-software/design-system`);
    const { openWritingBox, writingLook }: typeof import("./index.ts") = await import(
      `${location.origin}/index.ts`
    );
    const box = openWritingBox({
      name: "Your reply",
      letters: 40,
      pictures: { most: 2, mostBytes: 300_000, longestSide: 100 },
      pictureSigns: { addHow: "Paste with the paste key", leaveOut: "x" },
    });
    const screen = openScreen({ name: "own-signs" });
    screen.wear(writingLook);
    screen.add(box.node);
    const canvas = document.createElement("canvas");
    canvas.getContext("2d");
    const picture = await new Promise<Blob | null>((done) => {
      canvas.toBlob(done);
    });
    box.put({ words: "", pictures: picture ? [picture] : [] });
    await screen.ready;
  });
  const own = page.locator("[data-screen=own-signs]");
  const add = own.getByRole("button", { name: "Add pictures" });
  await add.hover();
  await own.getByText("Paste with the paste key").waitFor();
  const leaveOut = own.getByRole("button", { name: "Leave this picture out" });
  assert.equal(await leaveOut.textContent(), "x");
  assert.equal(await leaveOut.locator(".icon").count(), 0);
  const isDressed = await own.locator(".writing").evaluate((box) => getComputedStyle(box).display);
  assert.equal(isDressed, "grid", "a box that came before its screen looks like any other");
});

test("A letter arrived twice, because its answer was lost.", inBrowser, async (t) => {
  const page = await openBox(t);
  const pictures = picturesOf(page);
  const send = keyOf(page);
  await give(page, "paste");
  await pictures.waitFor();

  await send.click();
  await page.getByText("The line is broken.").waitFor();
  await page.evaluate("void (holding.until = new Promise((done) => { holding.end = done; }))");
  await send.click();
  await page.getByText("Sending…").waitFor();
  await give(page, "paste");
  await pictures.nth(1).waitFor();
  await page.evaluate("holding.end()");
  await pictures.nth(1).waitFor({ state: "detached" });
  assert.equal(await pictures.count(), 1, "a picture that came meanwhile stays");

  await send.click();
  await pictures.waitFor({ state: "detached" });
  const [first, again, next] = await page.evaluate<string[]>("ids");
  assert.equal(again, first, "the same content has the same id");
  assert.notEqual(next, first, "other content is another letter");
});

const openNote = (t: TestContext): Promise<Page> =>
  openPage(t, { width: 500, height: 400, page: "fixtures/closed-root.html" });

const pasteInside = (page: Page, name: string, type: string, bytes = 10): Promise<void> =>
  page.evaluate(
    async ([name, type, bytes]) => {
      const { field }: WritingBox = Reflect.get(globalThis, "box");
      const canvas = document.createElement("canvas");
      canvas.getContext("2d")?.fillRect(0, 0, canvas.width, canvas.height);
      const drawn = await new Promise<Blob | null>((done) => {
        canvas.toBlob(done);
      });
      const pasted = new DataTransfer();
      const content = type === "image/png" ? (drawn ?? "") : "a".repeat(bytes);
      pasted.items.add(new File([content], name, { type }));
      field.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, clipboardData: pasted }));
    },
    [name, type, bytes] as const,
  );
const seenOf = (page: Page) =>
  page.evaluate(() => {
    const { node, pictures }: WritingBox = Reflect.get(globalThis, "box");
    return {
      taken: pictures.map(({ type }) => type),
      keys: [...node.querySelectorAll(".writing-drop")].map((key) => key.ariaLabel),
      told: node.querySelector(".writing-told")?.textContent,
    };
  });

test("A paste that stays inside a closed root was not heard.", inBrowser, async (t) => {
  const page = await openNote(t);
  await pasteInside(page, "a.png", "image/png");
  await page.waitForFunction("box.pictures.length > 0");
  assert.deepEqual((await seenOf(page)).taken, ["image/png"], "a file stays as it is");
});

test("A page with a strict policy refused the small picture.", inBrowser, async (t) => {
  const page = await openNote(t);
  await pasteInside(page, "a.png", "image/png");
  const middle = await page.waitForFunction(() => {
    const { node }: WritingBox = Reflect.get(globalThis, "box");
    const small = node.querySelector<HTMLCanvasElement>(".writing-drop canvas");
    const dot = small?.getContext("2d")?.getImageData(small.width / 2, small.height / 2, 1, 1);
    return dot?.data[3] ? [...dot.data] : undefined;
  });
  assert.deepEqual(await middle.jsonValue(), [0, 0, 0, 255]);
});

test(
  "The small picture beside a name showed a part of it, without an edge.",
  inBrowser,
  async (t) => {
    const page = await openNote(t);
    await pasteInside(page, "a.png", "image/png");
    await page.waitForFunction("box.node.querySelector('.writing-drop canvas')?.width === 240");
    const [ofPicture, ofBox, edge] = await page.evaluate(() => {
      const { node }: WritingBox = Reflect.get(globalThis, "box");
      const small = node.querySelector(".writing-drop canvas") as HTMLCanvasElement;
      const { width, height } = small.getBoundingClientRect();
      const { outlineStyle } = getComputedStyle(small);
      return [small.width / small.height, width / height, outlineStyle] as const;
    });
    assert.ok(Math.abs(ofPicture - ofBox) < 0.1, `${ofPicture}, and ${ofBox} as shown`);
    assert.equal(edge, "solid");
  },
);

test("a box for files takes every kind, up to its size", inBrowser, async (t) => {
  const page = await openNote(t);
  await pasteInside(page, "plan.pdf", "application/pdf");
  await page.waitForFunction("box.pictures.length > 0");
  assert.deepEqual(await seenOf(page), {
    taken: ["application/pdf"],
    keys: ["Leave out plan.pdf"],
    told: "",
  });
  await pasteInside(page, "long.pdf", "application/pdf", 1024 * 1024 + 1);
  await page.waitForFunction("box.node.textContent.includes('long.pdf')");
  await pasteInside(page, "notes", "");
  await page.waitForFunction("box.pictures.length > 1");
  assert.deepEqual((await seenOf(page)).taken, ["application/pdf", ""]);
});

test("a page that shows pictures large gives each one two keys", inBrowser, async (t) => {
  const page = await openBox(t);
  await page.evaluate(async () => {
    const { openScreen } = await import(`${location.origin}/@id/@melodic-software/design-system`);
    const { openWritingBox }: typeof import("./index.ts") = await import(
      `${location.origin}/index.ts`
    );
    const screen = openScreen({ name: "large-pictures" });
    const box = openWritingBox({
      screen,
      name: "Your note",
      letters: 40,
      pictures: { most: 2, mostBytes: 300_000 },
      openPicture(pictures, at) {
        document.title = pictures.map(({ type }) => type).join() + at;
      },
    });
    const files = ["a.txt", "b.csv"].map(
      (name) => new File(["a"], name, { type: name === "a.txt" ? "text/plain" : "text/csv" }),
    );
    box.put({ words: "", pictures: files });
    screen.add(box.node);
    await screen.ready;
  });
  await page.getByRole("button", { name: "Open b.csv" }).click();
  assert.equal(await page.title(), "text/plain,text/csv1");
  await page.getByRole("button", { name: "Leave out a.txt" }).click();
  assert.equal(await page.getByRole("button", { name: "Open a.txt" }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "Open b.csv" }).count(), 1);
});

test("The paper clip had a row of its own with nothing in it.", inBrowser, async (t) => {
  const page = await openNote(t);
  const heights = await page.evaluate(() => {
    const { node, field }: WritingBox = Reflect.get(globalThis, "box");
    const clip = node.querySelector(".writing-add");
    return [node, field, clip].map((one) => one?.getBoundingClientRect().height);
  });
  const [box, field, clip] = heights;
  assert.ok(clip && field, "both can be seen");
  assert.equal(box, clip);
});

test("The words of a full field touched its edge.", inBrowser, async (t) => {
  const page = await openNote(t);
  const { space, inFull, scrolls } = await page.evaluate(() => {
    const { field }: WritingBox = Reflect.get(globalThis, "box");
    const heightOf = (lines: number): number => {
      field.value = Array(lines).fill("One more line").join("\n");
      return field.getBoundingClientRect().height;
    };
    const lineHeight = heightOf(4) - heightOf(3);
    const space = (heightOf(1) - lineHeight) / 2;
    heightOf(12);
    const inFull = [field.clientTop, field.offsetHeight - field.clientTop - field.clientHeight];
    return { space, inFull, scrolls: field.scrollHeight > field.clientHeight + lineHeight };
  });
  assert.ok(scrolls && space > 2, `${space}`);
  assert.ok(Math.min(...inFull) > space - 1.5, `${inFull} instead of ${space}`);
});

for (const scale of [1, 1.25, 1.5, 2]) {
  test(`the word Send is in the middle of its key at ${scale}`, inBrowser, async (t) => {
    const page = await openBox(t, scale);
    await keyOf(page).waitFor();
    assert.deepEqual(await offMiddle(page), []);
  });
}
for (const colorScheme of ["light", "dark"] as const) {
  test(
    `the field and its key have the same ring in ${colorScheme} colors`,
    inBrowser,
    async (t) => {
      const page = await openBox(t);
      await page.emulateMedia({ colorScheme });
      await keyOf(page).waitFor();
      assert.deepEqual(await ringFaults(page, "textarea, button:not([disabled])"), []);
    },
  );
}

test("what a box keeps telling stays, whatever else it says", inBrowser, async (t) => {
  const page = await openBox(t);
  await page.evaluate(() => {
    const { keepTelling, tell, put }: WritingBox = Reflect.get(globalThis, "box");
    keepTelling("Kept on this computer");
    tell("Sending");
    tell("");
    put({ words: "", pictures: [] });
  });
  const lasting = page.getByText("Kept on this computer");
  assert.equal(await lasting.isVisible(), true);
  await page.evaluate(() => {
    const { keepTelling }: WritingBox = Reflect.get(globalThis, "box");
    keepTelling("");
  });
  assert.equal(await lasting.count(), 0);
});

test("a box that hears only its own pastes leaves the others to the page", inBrowser, async (t) => {
  const page = await openBox(t);
  const heard = await page.evaluate(async () => {
    const { openScreen } = await import(`${location.origin}/@id/@melodic-software/design-system`);
    const { openWritingBox }: typeof import("./index.ts") = await import(
      `${location.origin}/index.ts`
    );
    const { dispose }: WritingBox = Reflect.get(globalThis, "box");
    dispose();
    const screen = openScreen({ name: "own-pastes" });
    const box = openWritingBox({
      screen,
      name: "Your note",
      letters: 40,
      pictures: { most: 2 },
      pasteOn: "box",
    });
    screen.add(box.node);
    await screen.ready;
    const isHeard = (target: EventTarget): boolean => {
      const pasted = new DataTransfer();
      pasted.items.add(new File(["a"], "a.txt", { type: "text/plain" }));
      const about = { bubbles: true, composed: true, cancelable: true };
      const event = new ClipboardEvent("paste", { ...about, clipboardData: pasted });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    return { elsewhere: isHeard(document.body), inside: isHeard(box.field) };
  });
  assert.deepEqual(heard, { elsewhere: false, inside: true });
});
