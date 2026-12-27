import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { describe } from "node:test";
import { pathToFileURL } from "node:url";

import { ask, newFolder, serve, withNetwork } from "./fixtures/ask.ts";
import { putSmallPage } from "./fixtures/small-page.ts";
import { pagesFrom } from "./index.ts";

const above = newFolder();
const page = putSmallPage(above);
const { folder } = page;
function put(name: string, content = "secret harbor"): void {
  mkdirSync(dirname(join(above, name)), { recursive: true });
  writeFileSync(join(above, name), content);
}
describe("the files of a page", withNetwork, async () => {
  const { address } = await serve({
    "GET /": pagesFrom(page),
    "GET /guests/": pagesFrom({
      folder,
      start: "start.html",
      allows: { "frame-src": ["http://localhost:4000"], "media-src": ["blob:"] },
    }),
  });

  test("An address led out of the folder.", async () => {
    put("outside.html");
    put("outside/inner.html");
    put("page-beside/other.html");
    put("page/.hidden/keys.json");
    put("page/.env.json");
    symlinkSync(join(above, "outside.html"), join(folder, "link.html"));
    symlinkSync(join(above, "outside"), join(folder, "linked"), "junction");
    symlinkSync(join(above, "page-beside"), join(folder, "beside"), "junction");
    symlinkSync(join(folder, ".env.json"), join(folder, "seen.json"));
    symlinkSync(join(folder, ".hidden"), join(folder, "seen"), "junction");
    const tries = [
      "/../outside.html",
      "/%2e%2e/outside.html",
      "/..%2foutside.html",
      "/..%2Foutside.html",
      "/%2e%2e%2foutside.html",
      "/%252e%252e%252foutside.html",
      "/..%5coutside.html",
      "/..\\outside.html",
      "/inside/..%2f..%2foutside.html",
      "/inside/../../outside.html",
      "/../page-beside/other.html",
      "/packages/a-package/../outside.html",
      "/packages/a-package/..%2foutside.html",
      "/packages/a-package/source/..%2f..%2f..%2foutside.html",
      "/guests/..%2f..%2foutside.html",
      `/${join(above, "outside.html")}`,
      `/${encodeURIComponent(join(above, "outside.html"))}`,
      `/${encodeURIComponent(pathToFileURL(join(above, "outside.html")).href)}`,
      "/link.html",
      "/linked/inner.html",
      "/beside/other.html",
      "/.hidden/keys.json",
      "/.env.json",
      "/seen.json",
      "/seen/keys.json",
      "/start.html%00.png",
      "/start.html/",
      "/inside",
      "/inside/",
      "/%zz",
    ];
    for (const path of tries) {
      const { status, text } = await ask(address, path);
      assert.equal(status, 404, path);
      assert.doesNotMatch(text, /harbor/, path);
    }
    assert.equal((await ask(address, "/inside/deep.html")).status, 200);
  });

  test("a folder beside the page has an address of its own, and nothing leads out of it", async () => {
    put("core/wind.ts", "export const wind: number = 3;");
    put("core/.keys.json");
    symlinkSync(join(above, "outside.html"), join(above, "core/link.html"));
    const { address: withCore } = await serve({
      "GET /": pagesFrom({ ...page, folders: { core: join(above, "core") } }),
    });
    const asked = new URL("inside/../../core/wind.ts", withCore).pathname;
    assert.match((await ask(withCore, asked)).text, /^export const wind {9}= 3;$/);
    assert.equal((await ask(withCore, "/start.ts")).status, 200);
    assert.equal((await ask(withCore, "/packages/a-package/doubled.ts")).status, 200);
    for (const path of [
      "/core/..%2foutside.html",
      "/core/.keys.json",
      "/core/link.html",
      "/core/",
    ]) {
      const { status, text } = await ask(withCore, path);
      assert.equal(status, 404, path);
      assert.doesNotMatch(text, /harbor/, path);
    }
    assert.equal((await ask(address, "/core/wind.ts")).status, 404);
  });

  test("A start page in a folder below opened, and nothing that it loads was found.", () => {
    assert.throws(() => pagesFrom({ folder, start: "inside/deep.html" }), /not at inside\/deep/);
  });

  test("each kind of file arrives, and an unknown one says so", async () => {
    const types = {
      "horse.glb": "model/gltf-binary",
      "rules.wasm": "application/wasm",
      "icon.ico": "image/vnd.microsoft.icon",
      "steps.unknown": "application/octet-stream",
    };
    for (const [name, type] of Object.entries(types)) {
      put(`page/${name}`, "content");
      const { status, headers, text } = await ask(address, `/${name}`);
      assert.deepEqual([status, headers["content-type"], text], [200, type, "content"]);
    }
  });

  test("a browser gets JavaScript for TypeScript, line by line the same", async (context) => {
    const { headers, text } = await ask(address, "/start.ts");
    assert.match(String(headers["content-security-policy"]), /default-src 'none'/);
    assert.match(headers["content-type"] ?? "", /^text\/javascript/);
    assert.match(text, /\nconst kites {9}= doubled\(2\);\n/);
    const inPackage = await ask(address, "/packages/a-package/doubled.ts");
    assert.match(inPackage.text, /export const doubled/);
    const warned = context.mock.method(process, "emitWarning", () => undefined);
    put("page/kinds.ts", "enum Kind { Kite }");
    assert.equal((await ask(address, "/kinds.ts")).status, 500);
    assert.match(String(warned.mock.calls[0]?.arguments[0]), /enum is not supported/);
  });

  test("a page finds a package by its name, from any depth", async () => {
    for (const path of ["/", "/inside/deep.html"]) {
      const { text, headers } = await ask(address, path);
      const map = JSON.parse(/<script type="importmap">(.*?)<\/script>/.exec(text)?.[1] ?? "{}");
      const entry = new URL(map.imports["a-package"], new URL(path, address)).pathname;
      assert.equal(entry, "/packages/a-package/source/entry.ts", path);
      assert.equal((await ask(address, entry)).status, 200);
      assert.match(String(headers["content-security-policy"]), /script-src 'self' 'sha256-/);
    }
  });

  test("A file name that ends in capitals was sent as it is on the disk.", async () => {
    put("page/KITES.TS", "export const kites: number = 2;");
    put("page/KITES.HTML", '<script type="module" src="KITES.TS"></script>');
    assert.match((await ask(address, "/KITES.TS")).text, /^export const kites {9}= 2;$/);
    assert.match((await ask(address, "/KITES.HTML")).text, /^<script type="importmap">/);
  });

  test("The files of one package were looked for in another, whose name begins the same.", async () => {
    const entries = ["lamp", "lamp/oil/burner"].map((name, at) => {
      put(`${at}/package.json`, "{}");
      put(`${at}/entry.js`, name);
      return [name, pathToFileURL(join(above, `${at}/entry.js`)).href] as const;
    });
    for (const inOrder of [entries, entries.toReversed()]) {
      const { address: lamps } = await serve({
        "GET /": pagesFrom({ folder, start: "start.html", packages: Object.fromEntries(inOrder) }),
      });
      for (const [name] of inOrder) {
        assert.equal((await ask(lamps, `/packages/${name}/entry.js`)).text, name);
      }
    }
  });

  test("a page may do more only where somebody said so", async () => {
    const rules = async (path: string) =>
      String((await ask(address, path)).headers["content-security-policy"]).split("; ");
    const usual = await rules("/");
    assert.ok(usual.includes("connect-src 'self'"));
    assert.ok(usual.includes("frame-ancestors 'none'"));
    assert.ok(!usual.some((rule) => rule.startsWith("frame-src")));
    const more = await rules("/guests/");
    assert.ok(more.includes("frame-src http://localhost:4000"));
    assert.ok(more.includes("media-src 'self' blob:"));
  });
});
