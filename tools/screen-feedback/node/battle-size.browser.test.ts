import { join } from "node:path";
import { gzipSync } from "node:zlib";

import type { Frame } from "playwright-core";
import { build } from "vite";

import { bundle } from "./bundle.ts";
import { type Any, attempt, entry, here, say } from "./fixtures/measuring.ts";
import { newProfile } from "./fixtures/ordinary-browsers.ts";
import { servePages } from "./fixtures/pages.ts";
import { personAt } from "./fixtures/person.ts";

here("size", async () => {
  const zipped = (code: string) => gzipSync(code, { level: 9 }).length;
  const tell = (name: string, code: string) => {
    const fonts = [...code.matchAll(/data:(?:font|application\/font)[^"')]*/g)].map(
      ([one]) => one.length,
    );
    say(`size ${name}`, {
      bytes: code.length,
      gzip: zipped(code),
      fonts: fonts.reduce((a, b) => a + b, 0),
      fontFiles: fonts.length,
    });
  };
  const whole = await bundle(entry, { isModule: true });
  tell("one file with the camera", whole);
  tell("camera alone", await bundle("picture/page-picture.ts", { isModule: true }));
  tell("served tool", await bundle("served.ts", {}));
  tell("launcher", await bundle("launcher.ts", { tool: "x.js" }));
  const weights = new Map<string, number>();
  await build({
    configFile: false,
    root: join(import.meta.dirname, "..", "browser"),
    logLevel: "error",
    publicDir: false,
    define: { "import.meta.url": JSON.stringify("https://tool.invalid/") },
    plugins: [
      {
        name: "weigh",
        generateBundle(_options, output) {
          for (const file of Object.values(output)) {
            if (file.type === "chunk") {
              for (const [id, { renderedLength }] of Object.entries(file.modules)) {
                const [, name = id] =
                  /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(id) ??
                  /(?:libraries|tools)\/([^/]+(?:\/[^/]+)?)/.exec(id) ??
                  [];
                weights.set(name, (weights.get(name) ?? 0) + renderedLength);
              }
            }
          }
        },
      },
    ],
    build: {
      write: false,
      target: "baseline-widely-available",
      assetsInlineLimit: () => true,
      rolldownOptions: { output: { codeSplitting: false, minify: false } },
      lib: {
        entry: join(import.meta.dirname, "fixtures/measured-page.ts"),
        formats: ["es"],
        name: "tool",
        fileName: "tool",
      },
    },
  });
  say(
    "size by part, before it is minified",
    [...weights].toSorted(([, one], [, other]) => other - one).slice(0, 25),
  );
});

here("sandbox", async (cleanUp) => {
  const script = await bundle(entry, { isModule: true });
  const site = await servePages(cleanUp);
  const picture =
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="600" height="300" fill="teal"/></svg>',
    );
  const html =
    '<!doctype html><meta charset="utf-8"><title>Pictures</title><body style="margin:0"><h1>Two pictures</h1><img id="river" alt="River at night" src=\'' +
    picture +
    '\'><button id="old" onclick="heardCopy()">Old copy</button><textarea id="held"></textarea><script>function heardCopy(){const t=document.querySelector("#held");t.value="old way";t.select();globalThis.oldWay=document.execCommand("copy")}</scr' +
    'ipt><script type="module">' +
    script.replaceAll("</script", "<\\/script") +
    "</scr" +
    "ipt>";
  say("sandbox file", { bytes: Buffer.byteLength(html), gzip: gzipSync(html).length });
  for (const alone of ["", "<script>globalThis.standsAlone=true</scr" + "ipt>"]) {
    for (const [name, attributes] of [
      ["allow-scripts", 'sandbox="allow-scripts"'],
      ["allow-scripts and clipboard-write", 'sandbox="allow-scripts" allow="clipboard-write"'],
      ["allow-scripts allow-downloads", 'sandbox="allow-scripts allow-downloads"'],
    ] as const) {
      const context = await newProfile("chromium", cleanUp);
      await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: site });
      const page = await context.newPage();
      const listening =
        "<script>globalThis.troubles=[];addEventListener('error',(e)=>troubles.push(String(e.message)));addEventListener('unhandledrejection',(e)=>troubles.push(String(e.reason)))</scr" +
        "ipt>";
      const errors: string[] = [];
      page.on("console", (one) => one.type() === "error" && errors.push(one.text().slice(0, 200)));
      page.on("pageerror", (one) => errors.push(String(one).slice(0, 200)));
      let downloads = 0;
      page.on("download", () => {
        downloads += 1;
      });
      await page.goto(`${site}/next`);
      await page.evaluate(
        ([markup, given]) => {
          document.body.style.margin = "0";
          document.body.innerHTML =
            "<iframe " +
            given +
            ' style="position:fixed;inset:0;width:100vw;height:100vh;border:0"></iframe>';
          (document.querySelector("iframe") as HTMLIFrameElement).srcdoc = markup;
        },
        [listening + alone + html, attributes] as const,
      );
      const result = await attempt(async () => {
        await page.waitForTimeout(3000);
        const frame = page.frames().at(-1) as Frame;
        const person = await personAt(page, frame);
        await attempt(() => person.press("Expand"));
        await person.press("Point");
        await frame.waitForFunction(() => getComputedStyle(document.body).cursor === "crosshair");
        await page.mouse.click(350, 200);
        await person.sees("Add");
        await person.write("This bank is too bright");
        await person.press("Add");
        const shown = await person.look((root) =>
          (root.querySelector(".desk") as HTMLElement).textContent.slice(0, 600),
        );
        const held = async () =>
          page.evaluate(() => navigator.clipboard.readText()).catch((e) => `ERROR ${e}`);
        await attempt(async () => person.press("Settings"));
        const copied = await attempt(async () => {
          await person.press("Copy as text");
          await page.waitForTimeout(500);
          return person.look((root) =>
            [...root.querySelectorAll(".copy")].map((one) => (one as HTMLElement).textContent),
          );
        });
        await page.bringToFront();
        const clipboard = await held();
        const exported = await attempt(async () => {
          await person.press("Export");
          await page.waitForTimeout(1500);
          return downloads;
        });
        await attempt(async () => person.press("Collapse"));
        const box = await frame.locator("#old").boundingBox();
        await page.mouse.click((box?.x ?? 0) + 10, (box?.y ?? 0) + 10);
        await page.waitForTimeout(300);
        const oldWay = await frame.evaluate(() => (globalThis as Any).oldWay);
        await page.mouse.click(5, 5);
        const afterOld = await held();
        const received = await frame.evaluate(() => (globalThis as Any).received?.length);
        return { shown, copied, clipboard, exported, oldWay, afterOld, received };
      });
      const seen = await attempt(() =>
        (page.frames().at(-1) as Frame).evaluate(() => ({
          troubles: (globalThis as Any).troubles,
          hosts: document.querySelectorAll("[data-screen-feedback]").length,
          origin: self.origin,
        })),
      );
      say(`sandbox ${alone ? "stands alone, " : ""}${name}`, {
        result,
        seen,
        errors: errors.slice(0, 8),
      });
    }
  }
});
