import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";

import { onScreen } from "@melodic-software/browser-fixtures";

const module = dirname(import.meta.dirname);
const besideThis = mkdtempSync(join(tmpdir(), "repository-beside-"));
after(() => rmSync(besideThis, { recursive: true, force: true }));
const packages = join(besideThis, "node_modules/@melodic-software");
cpSync(join(module, "node/fixtures/repository-beside"), besideThis, { recursive: true });
writeFileSync(join(besideThis, "package.json"), JSON.stringify({ workspaces: ["pages/*"] }));
mkdirSync(packages, { recursive: true });
symlinkSync(module, join(packages, "design-system"), "junction");
const harbor = await onScreen(join(besideThis, "pages/harbor"));

test(
  "A page in a repository beside this one got no styles and no letters.",
  harbor.inBrowser,
  async (t) => {
    const page = await harbor.openPage(t, { width: 640, height: 480, page: "index.html" });
    assert.equal(await page.locator("p").textContent(), "navy loaded loaded loaded");
  },
);
