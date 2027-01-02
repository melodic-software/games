import assert from "node:assert/strict";
import test from "node:test";

import { heardAfter, inBrowser, openExample } from "#open-example.ts";

test("A pressed key stood lower than the keys beside it.", inBrowser, async (t) => {
  const page = await openExample(t);
  const keys = await page.evaluate(async () => {
    const parts: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
    const { button, make, openScreen, setLatched } = parts;
    const screen = openScreen({ name: "test" });
    const all = ["One", "Two", "Three"].map((words) => button({ words }, () => undefined));
    setLatched(all[1] as HTMLElement, true);
    all[2]?.classList.add("down");
    screen.add(make("div", { style: "display: flex; gap: 8px; padding: 20px" }, ...all));
    await screen.ready;
    return all.map((one) => {
      const { top, bottom } = one.getBoundingClientRect();
      return { place: [top, bottom], face: getComputedStyle(one).backgroundColor };
    });
  });
  const [first, pressed, down] = keys;
  assert.deepEqual([pressed?.place, down?.place], [first?.place, first?.place]);
  assert.notEqual(first?.face, pressed?.face, "it is seen that it is pressed");
});

test("Letters of the shortcuts were too small to read.", inBrowser, async (t) => {
  const page = await openExample(t);
  const key = await page
    .locator(".button kbd")
    .first()
    .evaluate((one) => {
      const { width, height } = one.getBoundingClientRect();
      return { size: Number.parseFloat(getComputedStyle(one).fontSize), width, height };
    });
  assert.ok(key.size >= 12 && key.width >= 18 && key.height >= 18, JSON.stringify(key));
});

test("a key that is held steers on, and switches the lamp only once", inBrowser, async (t) => {
  const page = await openExample(t);
  const lamp = page.getByRole("button", { name: "Lamp" });
  const thumbwheel = page.getByRole("slider", { name: "Direction of the light" });
  const turned = async (): Promise<number> =>
    Number(await thumbwheel.getAttribute("aria-valuenow"));
  const before = await turned();
  for (const key of ["Space", "ArrowRight"]) {
    await page.keyboard.down(key);
    await page.keyboard.down(key);
    await page.keyboard.down(key);
    await page.keyboard.up(key);
  }
  assert.equal(await lamp.getAttribute("aria-pressed"), "false");
  assert.equal(await turned(), before + 3);
});

test(
  "what a page says about a color or a size wins, and its own styles never get in",
  inBrowser,
  async (t) => {
    const page = await openExample(t);
    const seen = await page.evaluate(async () => {
      const parts: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
      const { button, make, openScreen, quietButton, tokenOf } = parts;
      document.head.append(
        make("style", {}, "div, p { color: red; display: none; font-size: 99px }"),
      );
      const styles = `data:text/css,${encodeURIComponent(":host { --paint: blue; --lift: 7px }")}`;
      const screen = openScreen({ name: "test", styles: [styles] });
      const words = make("p", {}, "Read me");
      screen.add(words);
      const before = getComputedStyle(words).visibility;
      await screen.ready;
      const now = getComputedStyle(words);
      return {
        before,
        after: now.visibility,
        own: [tokenOf(words, "paint"), tokenOf(words, "lift")],
        words: [now.color, now.display, Number.parseFloat(now.fontSize) < 30],
        keys: [
          button({ words: "Ring", class: "last" }, () => undefined, "small", "go").matches(
            ".button.small.go.last",
          ),
          quietButton({ words: "Ring", class: "last" }, () => undefined).matches(
            ".quiet-button.last",
          ),
        ],
        letters: [...document.fonts].map(({ family, status }) => `${family} ${status}`),
      };
    });
    assert.deepEqual([seen.before, seen.after], ["hidden", "visible"], "nothing is seen undressed");
    assert.deepEqual(seen.own, ["blue", "7px"]);
    assert.deepEqual(seen.words, ["rgb(29, 29, 32)", "block", true]);
    assert.deepEqual(seen.keys, [true, true], "the class of a page stands beside the look");
    assert.deepEqual(seen.letters, [
      '"Screen Words" loaded',
      '"Screen Figures" loaded',
      '"Screen Figures" loaded',
    ]);
  },
);

test("a page says where the host stands and whether it takes clicks", inBrowser, async (t) => {
  const page = await openExample(t);
  const seen = await page.evaluate(async () => {
    const { openScreen }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
    const rule =
      ":host { --screen-hands: auto; --screen-behind: blue; inset: 50px; pointer-events: all }";
    const styles = [`data:text/css,${encodeURIComponent(rule)}`];
    const { host, ready } = openScreen({ name: "test", styles });
    host.style.setProperty("--screen-inset", "10px 0 auto");
    host.style.setProperty("--screen-height", "120px");
    await ready;
    const { top, height } = host.getBoundingClientRect();
    const { pointerEvents, backgroundColor } = getComputedStyle(host);
    const { host: usual, ready: isUsualReady } = openScreen({ name: "usual" });
    await isUsualReady;
    return {
      own: { top, height, pointerEvents, backgroundColor },
      usual: [usual.clientHeight === innerHeight, getComputedStyle(usual).pointerEvents],
    };
  });
  assert.deepEqual(seen, {
    own: { top: 10, height: 120, pointerEvents: "auto", backgroundColor: "rgb(0, 0, 255)" },
    usual: [true, "none"],
  });
});

test("Larger letters failed where the browser keeps nothing.", inBrowser, async (t) => {
  const page = await openExample(t);
  await page.evaluate(() => localStorage.setItem("screen-parts", "null"));
  await page.reload();
  const seen = await page.evaluate(async () => {
    const { openScreen }: typeof import("../index.ts") = await import(
      `${location.origin}/index.ts`
    );
    const { comfort, host } = openScreen({ name: "test" });
    const before = comfort.size;
    const isClosed = (): never => {
      throw new Error("The storage is closed.");
    };
    Object.defineProperty(globalThis, "localStorage", { get: isClosed });
    let resized = 0;
    addEventListener("resize", () => {
      resized += 1;
    });
    comfort.setSize("large");
    return {
      sizes: [before, comfort.size, openScreen({ name: "next" }).comfort.size],
      larger: host.style.getPropertyValue("--larger"),
      resized,
    };
  });
  assert.deepEqual(seen, { sizes: ["normal", "large", "large"], larger: "1.15", resized: 1 });
});

test("One lost style sheet left a screen without its look.", inBrowser, async (t) => {
  const page = await openExample(t);
  let asked = 0;
  await page.route("**/lost-once.css", async (route) => {
    asked += 1;
    await (asked === 1
      ? route.abort()
      : route.fulfill({ contentType: "text/css", body: ".late { width: 7px }" }));
  });
  const width = await page.evaluate(async () => {
    const { make, openScreen }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
    const screen = openScreen({ name: "test", styles: [`${location.origin}/lost-once.css`] });
    const late = make("div", { class: "late" });
    screen.add(late);
    await screen.ready;
    return late.offsetWidth;
  });
  assert.deepEqual({ asked, width }, { asked: 2, width: 7 });
});

test("a hidden screen rests, and one that is removed leaves nothing", inBrowser, async (t) => {
  const page = await openExample(t);
  await page.evaluate(async () => {
    const { openScreen }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
    const screen = openScreen({ name: "test" });
    const heard: string[] = Reflect.get(globalThis, "heard");
    const press = (): unknown => heard.push("test");
    screen.listen([{ keys: ["t"], shown: "T", does: "", group: "", press }]);
    screen.keepKeys(true);
    const drawing = screen.drawing(() => heard.push("painted"));
    await screen.ready;
    Object.assign(globalThis, { drawing, tried: screen });
  });
  const after = async (doing: "hide" | "show" | "remove") => {
    const isShown = await page.evaluate(async (what) => {
      Reflect.get(globalThis, "tried")[what]();
      Reflect.get(globalThis, "drawing").wish();
      for (let frame = 0; frame < 2; frame += 1) {
        await new Promise((drawn) => requestAnimationFrame(drawn));
      }
      return Reflect.get(globalThis, "tried").isShown;
    }, doing);
    return [isShown, ...(await heardAfter(page, "t"))];
  };
  assert.deepEqual(await after("hide"), [false, "test"]);
  assert.deepEqual(await after("show"), [true, "painted", "test"]);
  assert.deepEqual(await after("remove"), [false, "t"]);
  assert.equal(await page.locator("[data-screen=test]").count(), 0);
});

test("A page written anew broke a drawing that was still due.", inBrowser, async (t) => {
  const page = await openExample(t);
  const painted = await page.evaluate(async () => {
    const { openScreen }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
    const nextFrame = () => new Promise((drawn) => requestAnimationFrame(drawn));
    const screen = openScreen({ name: "test" });
    await screen.ready;
    let paintings = 0;
    const drawing = screen.drawing(() => {
      paintings += 1;
    });
    drawing.wish();
    await nextFrame();
    const before = paintings;
    drawing.wish();
    document.open();
    document.write("<!doctype html><body>");
    document.close();
    await nextFrame();
    return { before, after: paintings };
  });
  assert.deepEqual(painted, { before: 1, after: 1 });
});

test("a screen on top covers one that was opened later", inBrowser, async (t) => {
  const page = await openExample(t);
  const topmost = await page.evaluate(async () => {
    const { make, openScreen }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
    const top = openScreen({ name: "top", isOnTop: true });
    const below = openScreen({ name: "below" });
    for (const screen of [top, below]) {
      screen.add(make("div", { style: "position: absolute; inset: 0", class: "takes-hands" }));
      await screen.ready;
    }
    return document.elementFromPoint(50, 50)?.getAttribute("data-screen");
  });
  assert.equal(topmost, "top");
});

test(
  "long words stand under each other only where a radio group is too narrow",
  inBrowser,
  async (t) => {
    const page = await openExample(t);
    const rows = await page.evaluate(async () => {
      const { radioGroup, make, openScreen }: typeof import("../index.ts") = Reflect.get(
        globalThis,
        "parts",
      );
      const screen = openScreen({ name: "test" });
      const words = radioGroup({
        name: "Weather",
        options: [
          { value: "clear", words: "Clear" },
          { value: "storm", words: "Thunderstorms" },
        ],
        now: "clear",
        choose: () => undefined,
        look: "roomy",
      });
      const place = make("div", { style: "width: 600px" }, words.node);
      screen.add(place);
      await screen.ready;
      const count = (): number =>
        new Set(
          [...words.node.querySelectorAll("button")].map((one) => one.getBoundingClientRect().top),
        ).size;
      words.show("storm");
      const wide = count();
      place.style.width = "150px";
      dispatchEvent(new Event("resize"));
      return [wide, count()];
    });
    assert.deepEqual(rows, [1, 2]);
  },
);

test("A key in a closed root of another page had no way to its styles.", inBrowser, async (t) => {
  const page = await openExample(t);
  const seen = await page.evaluate(async () => {
    const { button, make, partStyles }: typeof import("../index.ts") = Reflect.get(
      globalThis,
      "parts",
    );
    const host = make("div");
    const root = host.attachShadow({ mode: "closed" });
    root.adoptedStyleSheets = await Promise.all(
      partStyles.map(async ({ href }) => {
        const answer = await fetch(href, { headers: { accept: "text/css" } });
        return new CSSStyleSheet().replace(await answer.text());
      }),
    );
    const key = button({ words: "Ring" }, () => undefined);
    root.append(key);
    document.body.append(host);
    const { display, borderTopWidth } = getComputedStyle(key);
    return [display, borderTopWidth];
  });
  assert.deepEqual(seen, ["inline-flex", "0px"]);
});

test("The ring around a title was square.", inBrowser, async (t) => {
  const page = await openExample(t);
  const corner = await page.evaluate(async () => {
    const { make, openScreen }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
    const screen = openScreen({ name: "test" });
    await screen.ready;
    const title = make("h2", { tabindex: -1 }, "Which one?");
    screen.add(title);
    title.focus({ focusVisible: true } as FocusOptions);
    return Number.parseFloat(getComputedStyle(title).borderTopLeftRadius);
  });
  assert.ok(corner > 2, `${corner}`);
});

for (const [colorScheme, file] of [
  ["dark", "colors.json"],
  ["light", "light-colors.json"],
] as const) {
  test(
    `a screen is ${colorScheme} as the computer, and a canvas can paint with it`,
    inBrowser,
    async (t) => {
      const page = await openExample(t);
      await page.emulateMedia({ colorScheme });
      const refused = await page.evaluate(async (path) => {
        const { tokenOf }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
        const host = document.querySelector("[data-screen]") ?? document.body;
        const ramp = document
          .createElement("canvas")
          .getContext("2d")
          ?.createLinearGradient(0, 0, 1, 0);
        const { default: colors } = await import(`${location.origin}/theme/${path}`);
        return Object.entries(colors).filter(([name, color]) => {
          ramp?.addColorStop(0, tokenOf(host, name));
          return tokenOf(host, name) !== color;
        });
      }, file);
      assert.deepEqual(refused, []);
      const ofBars = await page.evaluate(() => {
        const { make }: typeof import("../index.ts") = Reflect.get(globalThis, "parts");
        const probe = make("i", { style: "color: light-dark(rgb(1, 1, 1), rgb(2, 2, 2))" });
        document.querySelector("[data-screen]")?.shadowRoot?.append(probe);
        return getComputedStyle(probe).color;
      });
      assert.equal(ofBars, colorScheme === "light" ? "rgb(1, 1, 1)" : "rgb(2, 2, 2)");
    },
  );
}

test("what a canvas shows follows the computer from light to dark", inBrowser, async (t) => {
  const page = await openExample(t);
  const shown = (): Promise<string> =>
    page.evaluate(() => document.querySelector("canvas")?.toDataURL() ?? "");
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  const before = await shown();
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.waitForFunction(
    (one) => document.querySelector("canvas")?.toDataURL() !== one,
    before,
  );
  assert.notEqual(await shown(), before);
});

test(
  "In the colors of the system a key that is held down looked as if it was not.",
  inBrowser,
  async (t) => {
    const page = await openExample(t);
    await page.emulateMedia({ forcedColors: "active" });
    const key = await page.evaluateHandle(async () => {
      const { button, make, openScreen }: typeof import("../index.ts") = Reflect.get(
        globalThis,
        "parts",
      );
      const screen = openScreen({ name: "test" });
      const held = button({ words: "Hold" }, () => undefined);
      held.classList.add("down");
      const other = button({ words: "Leave" }, () => undefined);
      const middle = "position: absolute; left: 50%; top: 50%";
      screen.add(make("div", { style: middle }, held, other));
      await screen.ready;
      return held;
    });
    const faceOf = () => key.evaluate((one) => getComputedStyle(one).backgroundColor);
    const face = await faceOf();
    const atRest = await key.evaluate((one) => {
      const other = one.nextElementSibling;
      return other && getComputedStyle(other).backgroundColor;
    });
    assert.notEqual(face, atRest);
    await key.hover();
    await key.evaluate((one) => Promise.all(one.getAnimations().map(({ finished }) => finished)));
    assert.ok(await key.evaluate((one) => one.matches(":hover")));
    assert.equal(await faceOf(), face);
  },
);
