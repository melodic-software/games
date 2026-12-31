import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../scripts/check-boundaries.mjs", import.meta.url));
const SRC = fileURLToPath(new URL("../src/", import.meta.url));

const check = (root) => {
  const run = spawnSync(process.execPath, ["--experimental-vm-modules", SCRIPT, root], {
    encoding: "utf8",
  });
  assert.notEqual(run.status, 2, run.stderr);
  return { status: run.status, report: JSON.parse(run.stdout) };
};

const trees = [];
after(() => {
  for (const tree of trees) {
    rmSync(tree, { recursive: true, force: true });
  }
});

function tree(files) {
  const root = mkdtempSync(join(tmpdir(), "sql-server-boundary-"));
  trees.push(root);
  for (const [path, text] of Object.entries({ "main.ts": "", ...files })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const srcCheck = check(SRC);

describe("the module boundaries of src/", () => {
  const { status, report } = srcCheck;

  it("holds no violation", () => {
    assert.deepEqual(report.violations, []);
    assert.equal(status, 0);
  });

  it("read every module and the composition root's adapter imports", () => {
    assert.ok(report.modules >= 20, `only ${report.modules} modules were read`);
    const adapters = report.edges.filter(
      ({ from, to }) =>
        (from === "main.ts" || from.startsWith("main/")) && to.startsWith("adapters/"),
    );
    assert.ok(adapters.length >= 3, "main imports the driver, identity and secret adapters");
  });
});

describe("the boundary check refuses", () => {
  const cases = [
    {
      name: "a slice importing another slice",
      files: {
        "features/read/a.ts": "import { x } from '../write/b.ts';\nexport const y = x;\n",
        "features/write/b.ts": "export const x = 1;\n",
      },
      reason: "features/read/a.ts imports ../write/b.ts: a slice imports another slice",
    },
    {
      name: "the kernel importing a slice",
      files: {
        "kernel/session/k.ts": "import '../../features/read/a.ts';\n",
        "features/read/a.ts": "",
      },
      reason:
        "kernel/session/k.ts imports ../../features/read/a.ts: the kernel imports a slice or an outer layer",
    },
    {
      name: "an adapter importing an adapter from another port",
      files: {
        "adapters/secret/a.ts": "import '../clock/system.ts';\n",
        "adapters/clock/system.ts": "",
      },
      reason: "adapters/secret/a.ts imports ../clock/system.ts: only main.ts imports an adapter",
    },
    {
      name: "a module other than main.ts importing an adapter",
      files: {
        "mcp/m.ts": "import '../adapters/clock/system.ts';\n",
        "adapters/clock/system.ts": "",
      },
      reason: "mcp/m.ts imports ../adapters/clock/system.ts: only main.ts imports an adapter",
    },
    {
      name: "the kernel importing an adapter at run time",
      files: {
        "kernel/policy/p.ts": 'export const load = () => import("../../adapters/x/a.ts");\n',
        "adapters/x/a.ts": "",
      },
      reason: "kernel/policy/p.ts imports ../../adapters/x/a.ts: only main.ts imports an adapter",
    },
    {
      name: "a pure module reaching a node: built-in through another module",
      files: {
        "kernel/policy/p.ts": "import './q.ts';\n",
        "kernel/policy/q.ts": "import { readFileSync } from 'node:fs';\nexport { readFileSync };\n",
      },
      reason: "kernel/policy/p.ts is pure but reaches kernel/policy/q.ts, which imports node:fs",
    },
    {
      name: "a pure module naming process",
      files: { "features/read/statement.ts": "export const limit = process.env.LIMIT;\n" },
      reason:
        "features/read/statement.ts is pure but reaches features/read/statement.ts, which names process",
    },
    {
      name: "a slice importing a layer other than the kernel",
      files: { "features/read/a.ts": "import '../../mcp/m.ts';\n", "mcp/m.ts": "" },
      reason:
        "features/read/a.ts imports ../../mcp/m.ts: a slice imports a layer other than the kernel",
    },
    {
      name: "mcp importing a slice",
      files: { "mcp/m.ts": "import '../features/read/a.ts';\n", "features/read/a.ts": "" },
      reason: "mcp/m.ts imports ../features/read/a.ts: mcp imports a layer other than the kernel",
    },
    {
      name: "descriptor.ts importing a slice",
      files: { "descriptor.ts": "import './features/read/a.ts';\n", "features/read/a.ts": "" },
      reason:
        "descriptor.ts imports ./features/read/a.ts: descriptor.ts imports only kernel, mcp or workspace packages",
    },
    {
      name: "launch.ts importing the kernel",
      files: { "launch.ts": "import './kernel/config/k.ts';\n", "kernel/config/k.ts": "" },
      reason: "launch.ts imports ./kernel/config/k.ts: launch.ts imports only main.ts",
    },
    {
      name: "a module of src/ importing a setup script",
      files: { "mcp/m.ts": "import '#src/skills/setup/scripts/s.mjs';\n" },
      reason:
        "mcp/m.ts imports #src/skills/setup/scripts/s.mjs: only a setup script imports a setup script",
    },
    {
      name: "a module imported by a value",
      files: { "adapters/driver/d.ts": "export const load = (name) => import(name);\n" },
      reason: "adapters/driver/d.ts: imports a module named by a value",
    },
  ];

  for (const { name, files, reason } of cases) {
    it(name, () => {
      const { status, report } = check(tree(files));
      assert.equal(status, 1);
      assert.ok(report.violations.includes(reason), JSON.stringify(report.violations));
    });
  }
});

describe("the setup scripts", () => {
  function checkPackage(setupScript) {
    const root = tree({
      "src/main.ts": "",
      "src/launch.ts": "import './main.ts';\n",
      "src/mcp/launch-args.ts": "",
      "src/kernel/config/model.ts": "",
      "src/adapters/config/file.ts": "",
      "src/features/read/tools.ts": "",
      "skills/setup/scripts/helper.mjs": "",
      "skills/setup/scripts/check.mjs": setupScript,
    });
    return check(join(root, "src"));
  }

  it("are scanned with src/", () => {
    assert.ok(
      srcCheck.report.edges.some(
        ({ from, to }) =>
          from === "skills/setup/scripts/check-setup.mjs" && to === "adapters/config/file.ts",
      ),
    );
  });

  it("may import the kernel, the adapters, launch-args, launch.ts and one another via #dist/*.js", () => {
    const { status, report } = checkPackage(
      "import '#dist/kernel/config/model.js';\nimport '#dist/adapters/config/file.js';\n" +
        "import '#dist/mcp/launch-args.js';\nimport '#dist/launch.js';\nimport './helper.mjs';\n",
    );
    assert.deepEqual(report.violations, []);
    assert.equal(status, 0);
  });

  it("may not import #src/* directly", () => {
    const { status, report } = checkPackage("import '#src/kernel/config/model.ts';\n");
    assert.equal(status, 1);
    assert.deepEqual(report.violations, [
      "skills/setup/scripts/check.mjs imports #src/kernel/config/model.ts: a setup script imports compiled #dist/*.js, not #src/*",
    ]);
  });

  it("may not import a feature slice", () => {
    const { status, report } = checkPackage("import '#dist/features/read/tools.js';\n");
    assert.equal(status, 1);
    assert.deepEqual(report.violations, [
      "skills/setup/scripts/check.mjs imports #dist/features/read/tools.js: a setup script imports only the kernel, the adapters, mcp/launch-args.ts, descriptor.ts and launch.ts",
    ]);
  });
});
