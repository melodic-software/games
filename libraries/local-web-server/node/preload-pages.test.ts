import assert from "node:assert/strict";
import { cpSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { ask, newFolder, serve, withNetwork } from "./fixtures/ask.ts";
import { putSmallPage } from "./fixtures/small-page.ts";
import { pagesFrom, preloadPages } from "./index.ts";

test(
  "a preloaded page stays as it was when its files are changed or gone",
  withNetwork,
  async () => {
    const [home, same] = [newFolder(), newFolder()];
    const page = putSmallPage(home);
    cpSync(home, same, { recursive: true });
    const { address: usual } = await serve({ "GET /": pagesFrom(putSmallPage(same)) });
    const { address } = await serve({ "GET /": await preloadPages(page) });
    writeFileSync(join(home, "page/start.ts"), "throw new Error();");
    rmSync(join(home, "package"), { recursive: true });
    for (const path of [
      "/",
      "/start.html",
      "/start.ts",
      "/inside/deep.html",
      "/packages/a-package/doubled.ts",
    ]) {
      const [loaded, live] = [await ask(address, path), await ask(usual, path)];
      assert.equal(loaded.status, 200, path);
      assert.deepEqual(
        [loaded.text, loaded.headers["content-type"], loaded.headers["content-security-policy"]],
        [live.text, live.headers["content-type"], live.headers["content-security-policy"]],
      );
    }
  },
);

test("a hidden file is no part of a preloaded page", withNetwork, async () => {
  const home = newFolder();
  const page = putSmallPage(home);
  writeFileSync(join(home, "page/.secret.html"), "secret harbor");
  const { address } = await serve({ "GET /": await preloadPages(page) });
  assert.equal((await ask(address, "/.secret.html")).status, 404);
});

test(
  "a link in a page is followed only inside the page, and never in a circle",
  withNetwork,
  async () => {
    const home = newFolder();
    const page = putSmallPage(home);
    mkdirSync(join(home, "outside"));
    writeFileSync(join(home, "outside/inner.html"), "secret harbor");
    for (const [name, target] of [
      ["linked", "page/inside"],
      ["circle", "page"],
      ["out", "outside"],
      ["gone", "nowhere"],
    ] as const) {
      symlinkSync(join(home, target), join(home, "page", name), "junction");
    }
    const { address } = await serve({ "GET /": await preloadPages(page) });
    assert.equal((await ask(address, "/linked/deep.html")).status, 200);
    for (const path of ["/out/inner.html", "/gone", "/linked"]) {
      assert.equal((await ask(address, path)).status, 404, path);
    }
  },
);

test("a file that cannot become JavaScript fails alone", withNetwork, async (context) => {
  const home = newFolder();
  const page = putSmallPage(home);
  writeFileSync(join(home, "package/kinds.ts"), "enum Kind { Kite }");
  const { address } = await serve({ "GET /": await preloadPages(page) });
  assert.equal((await ask(address, "/packages/a-package/doubled.ts")).status, 200);
  const warned = context.mock.method(process, "emitWarning", () => undefined);
  assert.equal((await ask(address, "/packages/a-package/kinds.ts")).status, 500);
  assert.match(String(warned.mock.calls[0]?.arguments[0]), /enum is not supported/);
});
