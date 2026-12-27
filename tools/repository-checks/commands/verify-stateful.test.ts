import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import { startStarterServer, verifyHttpContracts } from "./verify-stateful.ts";

test("starter stateful verification server serves stripped TypeScript, HTML, and SVG while rejecting traversal", async () => {
  const starterDir = path.resolve(import.meta.dirname, "..", "create-game", "templates", "browser");
  const server = await startStarterServer(starterDir);
  try {
    const checks = await verifyHttpContracts(server.baseUrl);
    assert.equal(checks.length, 3);
    for (const check of checks) {
      assert.equal(check.ok, true, `${check.name} failed: ${check.detail}`);
    }

    const mainJs = await fetch(`${server.baseUrl}/main.ts`);
    const jsText = await mainJs.text();
    assert.match(jsText, /requestAnimationFrame/u);
    assert.doesNotMatch(jsText, /: void\b/u);

    const traversal = await fetch(`${server.baseUrl}/..%2f..%2f..%2fpackage.json`);
    assert.equal(traversal.status, 404);
  } finally {
    await server.close();
  }
});
