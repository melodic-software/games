import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";

import { onScreen } from "./fixture-browser.ts";

const part = dirname(import.meta.dirname);
const { inBrowser, openPage } = await onScreen(join(part, "browser"));

test("An error on a page was put down to another test.", inBrowser, async () => {
  const ends: (() => Promise<void>)[] = [];
  const page = await openPage({ after: (tidy) => ends.push(tidy) }, { width: 640, height: 480 });
  const broken = page.waitForEvent("pageerror");
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error("The lamp is broken.");
    });
  });
  await broken;
  const [end] = ends;
  await assert.rejects(end?.() ?? Promise.resolve(), /The lamp is broken\./);
  assert.ok(page.isClosed());
});

const besideThis = mkdtempSync(join(tmpdir(), "repository-beside-"));
after(() => rmSync(besideThis, { recursive: true, force: true }));
const packages = join(besideThis, "node_modules/@melodic-software");
cpSync(join(part, "node/fixtures/repository-beside"), besideThis, { recursive: true });
writeFileSync(join(besideThis, "package.json"), JSON.stringify({ workspaces: ["games/*"] }));
mkdirSync(packages, { recursive: true });
symlinkSync(part, join(packages, "design-system"), "junction");
const harbor = await onScreen(join(besideThis, "games/harbor"));

test(
  "A page in a repository beside this one got no styles and no letters.",
  harbor.inBrowser,
  async (t) => {
    const page = await harbor.openPage(t, { width: 640, height: 480, page: "index.html" });
    assert.equal(await page.locator("p").textContent(), "navy loaded loaded loaded");
  },
);
