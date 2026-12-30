import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { checkWorkspaceBoundaries } from "./check-workspace-boundaries.mjs";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const tempDirs = [];

after(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeFixtureRepo(files) {
  const root = mkdtempSync(join(tmpdir(), "workspace-boundaries-"));
  tempDirs.push(root);
  for (const [relPath, content] of Object.entries(files)) {
    const abs = join(root, relPath);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, "utf8");
  }
  return root;
}

function pkgJson(name, extra = {}) {
  return JSON.stringify({
    name,
    type: "module",
    exports: { ".": "./src/index.ts" },
    ...extra,
  });
}

describe("workspace architecture boundaries", () => {
  it("passes cleanly across all packages and servers in the live repository", () => {
    const result = checkWorkspaceBoundaries(REPO_ROOT);
    assert.deepEqual(result.violations, []);
    assert.ok(result.workspaces >= 6, `expected >= 6 workspaces, got ${result.workspaces}`);
    assert.ok(result.scannedFiles >= 50, `expected >= 50 files, got ${result.scannedFiles}`);
  });

  it("rejects relative imports that escape a workspace boundary", () => {
    const root = makeFixtureRepo({
      "servers/alpha/package.json": pkgJson("@org/alpha"),
      "servers/alpha/src/index.ts":
        'import { x } from "../../beta/src/secret.ts";\nexport { x };\n',
      "servers/beta/package.json": pkgJson("@org/beta", { exports: { ".": "./src/secret.ts" } }),
      "servers/beta/src/secret.ts": "export const x = 1;\n",
    });
    const result = checkWorkspaceBoundaries(root);
    assert.equal(result.violations.length, 1);
    assert.match(result.violations[0], /escaping workspace boundary servers\/alpha\//);
  });

  it("rejects packages importing servers and servers importing sibling servers", () => {
    const root = makeFixtureRepo({
      "packages/shared/package.json": pkgJson("@org/shared", {
        dependencies: { "@org/alpha": "*" },
      }),
      "packages/shared/src/index.ts": 'import "@org/alpha";\n',
      "servers/alpha/package.json": pkgJson("@org/alpha", {
        dependencies: { "@org/beta": "*" },
      }),
      "servers/alpha/src/index.ts": 'import "@org/beta";\n',
      "servers/beta/package.json": pkgJson("@org/beta"),
      "servers/beta/src/index.ts": "export const ok = true;\n",
    });
    const result = checkWorkspaceBoundaries(root);
    assert.equal(result.violations.length, 2);
    assert.ok(result.violations.some((v) => v.includes("must not depend on servers/")));
    assert.ok(result.violations.some((v) => v.includes("sibling server package")));
  });

  it("rejects undeclared workspace package imports in non-test source files", () => {
    const root = makeFixtureRepo({
      "packages/shared/package.json": pkgJson("@org/shared"),
      "packages/shared/src/index.ts": "export const ok = true;\n",
      "servers/alpha/package.json": pkgJson("@org/alpha", { dependencies: {} }),
      "servers/alpha/src/index.ts": 'import { ok } from "@org/shared";\nexport { ok };\n',
      "servers/alpha/src/index.test.ts": 'import { ok } from "@org/shared";\nexport { ok };\n',
    });
    const result = checkWorkspaceBoundaries(root);
    assert.equal(result.violations.length, 1);
    assert.match(result.violations[0], /without declaring it in servers\/alpha\/package\.json/);
  });

  it("catches forbidden side-effect and dynamic imports mixed with named imports", () => {
    const root = makeFixtureRepo({
      "servers/alpha/package.json": pkgJson("@org/alpha", {
        exports: { ".": "./src/side-effect.ts" },
        dependencies: { "@org/beta": "*" },
      }),
      "servers/alpha/src/side-effect.ts": [
        'import "@org/beta";',
        'import { readFileSync } from "node:fs";',
        "export { readFileSync };",
        "",
      ].join("\n"),
      "servers/alpha/src/dynamic.ts": [
        'import "../../beta/src/secret.ts";',
        'export const load = () => import("@org/beta");',
        'export { readFileSync } from "node:fs";',
        "",
      ].join("\n"),
      "servers/beta/package.json": pkgJson("@org/beta"),
      "servers/beta/src/index.ts": "export const ok = true;\n",
      "servers/beta/src/secret.ts": "export const x = 1;\n",
    });
    const result = checkWorkspaceBoundaries(root);
    assert.equal(result.violations.length, 3);
    assert.ok(
      result.violations.some((v) => v.includes("side-effect.ts") && v.includes("@org/beta")),
    );
    assert.ok(
      result.violations.some((v) => v.includes("dynamic.ts") && v.includes("escaping workspace")),
    );
    assert.ok(result.violations.some((v) => v.includes("dynamic.ts") && v.includes("@org/beta")));
  });

  it("enforces zero runtime dependencies and ./sdk / ./testing isolation on packages/mcp-skills", () => {
    const root = makeFixtureRepo({
      "packages/mcp-skills/package.json": pkgJson("@org/mcp-skills", {
        dependencies: { zod: "^4.0.0" },
      }),
      "packages/mcp-skills/src/index.ts":
        'import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";\nexport { McpServer };\n',
      "packages/mcp-skills/src/sdk-adapter.ts":
        'import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";\nexport { McpServer };\n',
      "packages/mcp-skills/src/testing.ts":
        'import { Client } from "@modelcontextprotocol/sdk/client/index.js";\nexport { Client };\n',
    });
    const result = checkWorkspaceBoundaries(root);
    assert.equal(result.violations.length, 2);
    assert.ok(result.violations.some((v) => v.includes("must keep zero runtime dependencies")));
    assert.ok(
      result.violations.some(
        (v) =>
          v.includes("packages/mcp-skills/src/index.ts") &&
          v.includes("isolated to packages/mcp-skills/src/sdk-adapter.ts"),
      ),
    );
  });

  it("rejects direct node:fs or node:child_process imports inside harness-registrar adapters", () => {
    const root = makeFixtureRepo({
      "packages/harness-registrar/package.json": pkgJson("@org/harness-registrar"),
      "packages/harness-registrar/src/index.ts": "export const ok = true;\n",
      "packages/harness-registrar/src/adapters/codex.ts":
        'import { execFile } from "node:child_process";\nimport { readFileSync } from "node:fs";\nexport { execFile, readFileSync };\n',
    });
    const result = checkWorkspaceBoundaries(root);
    assert.equal(result.violations.length, 2);
    assert.ok(
      result.violations.some(
        (v) => v.includes("node:child_process") && v.includes("FsPort/ExecPort"),
      ),
    );
    assert.ok(
      result.violations.some((v) => v.includes("node:fs") && v.includes("FsPort/ExecPort")),
    );
  });

  it("enforces publish-ready ESM type and explicit existing exports", () => {
    const root = makeFixtureRepo({
      "servers/alpha/package.json": JSON.stringify({
        name: "@org/alpha",
        exports: { ".": { import: "./dist/missing.js" } },
      }),
      "servers/alpha/dist/other.js": "export const ok = true;\n",
      "servers/alpha/src/index.ts": "export const ok = true;\n",
    });
    const result = checkWorkspaceBoundaries(root);
    assert.equal(result.violations.length, 2);
    assert.ok(result.violations.some((v) => v.includes('"type": "module"')));
    assert.ok(result.violations.some((v) => v.includes('./dist/missing.js" does not exist')));
  });

  const violationsWithExports = (exports, built = {}) =>
    checkWorkspaceBoundaries(
      makeFixtureRepo({
        "servers/alpha/package.json": pkgJson("@org/alpha", { exports }),
        "servers/alpha/src/index.ts": "export const ok = true;\n",
        ...built,
      }),
    ).violations;

  for (const [name, exports] of [
    ["no exports", undefined],
    ["null", null],
    ["an empty map", {}],
    ["a plain string", "./src/index.ts"],
    ["a list", ["./src/index.ts"]],
  ]) {
    it(`rejects a package.json with ${name} where a map of exports belongs`, () => {
      const violations = violationsWithExports(exports);
      assert.equal(violations.length, 1);
      assert.match(
        violations[0],
        /servers\/alpha\/package\.json .*non-empty explicit "exports" map/,
      );
    });
  }

  it("rejects an export target that is no relative path, although the file exists", () => {
    const violations = violationsWithExports({ ".": "src/index.ts" });
    assert.equal(violations.length, 1);
    assert.match(violations[0], /"src\/index\.ts" must be a relative "\.\/" path/);
  });

  it("names only the missing file in a list of fallback targets", () => {
    const violations = violationsWithExports({
      ".": { import: ["./src/index.ts", "./src/missing.ts"] },
    });
    assert.equal(violations.length, 1);
    assert.match(violations[0], /"\.\/src\/missing\.ts" does not exist/);
  });

  it("accepts build output before the first build, and looks for it after one", () => {
    const exports = { ".": "./dist/index.js" };
    assert.deepEqual(violationsWithExports(exports), []);
    const afterBuild = violationsWithExports(exports, { "servers/alpha/dist/other.js": "" });
    assert.equal(afterBuild.length, 1);
    assert.match(afterBuild[0], /"\.\/dist\/index\.js" does not exist/);
  });

  it("rejects direct process.stdout access in non-CLI server runtime modules", () => {
    const root = makeFixtureRepo({
      "servers/alpha/package.json": pkgJson("@org/alpha"),
      "servers/alpha/src/index.ts": 'process.stdout.write("debug\\n");\n',
      "servers/alpha/src/index.test.ts": 'process.stdout.write("ok\\n");\n',
    });
    const result = checkWorkspaceBoundaries(root);
    assert.equal(result.violations.length, 1);
    assert.match(result.violations[0], /MCP stdio JSON-RPC framing stays uncorrupted/);
  });
});
