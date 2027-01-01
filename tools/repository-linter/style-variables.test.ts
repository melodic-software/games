import assert from "node:assert/strict";
import test from "node:test";

import { type KnownVariables, type StyleSource, undeclaredVariables } from "./style-variables.ts";

const nothing: KnownVariables = { shared: [], colors: [], builtAtRunTime: [] };
const source = (path: string, text: string): StyleSource => ({
  path,
  module: path.split("/").slice(0, 2).join("/"),
  text,
});
const page = "tools/clock/page.css";
const hand = ".hand { color: var(--tint); }";
const isMissing = (more: readonly StyleSource[], known: Partial<KnownVariables> = {}): boolean =>
  undeclaredVariables([source(page, hand), ...more], { ...nothing, ...known }).length > 0;

test("a name that nothing declares is found with its path and line", () => {
  const code = [
    'import { make, tokenOf } from "look";',
    'const color = tokenOf(hostOf(node, "clock"), "tint");',
    "const rule = `",
    `  .hand { width: \${width}px; height: var(--tall) }\`;`,
  ].join("\n");
  const sources = [
    source(page, ".face {\n  color: var(--tint);\n  width: calc(2 * var( --wide ));\n}\n"),
    source("tools/clock/index.html", '<p>\n<b style="color: var(--tint)">Noon</b></p>\n'),
    source("tools/clock/main.ts", code),
  ];
  assert.deepEqual(undeclaredVariables(sources, nothing), [
    "tools/clock/page.css:2: --tint",
    "tools/clock/page.css:3: --wide",
    "tools/clock/index.html:2: --tint",
    "tools/clock/main.ts:2: --tint",
    "tools/clock/main.ts:4: --tall",
  ]);
});

test("a use with a fallback passes, and the name in its fallback is still looked at", () => {
  const text = ".hand { color: var(--tint, red); width: var(--wide, var(--usual)); }";
  assert.deepEqual(undeclaredVariables([source(page, text)], nothing), [
    "tools/clock/page.css:1: --usual",
  ]);
});

test("a declaration in the same package counts, however it is written", () => {
  for (const [path, text] of [
    ["page.css", ":root { --tint: red; }"],
    ["page.css", ".face{color:red;--tint:red}"],
    ["page.css", "@property --tint { syntax: '<color>'; inherits: true; initial-value: red; }"],
    ["index.html", '<main style="--tint: red"></main>'],
    ["index.html", '<script>node.style.setProperty("--tint", "red");</script>'],
    ["main.ts", 'node.style.setProperty("--tint", "red");'],
    ["main.ts", 'const colors = { "--tint": "red" };'],
    ["main.ts", `const rule = \`.face { --tint: \${color}; }\`;`],
  ] as const) {
    assert.equal(isMissing([source(`tools/clock/${path}`, text)]), false, text);
  }
});

test("a name that is only mentioned is not declared", () => {
  for (const [path, text] of [
    ["page.css", "/* --tint: red; */"],
    ["page.css", "@container style(--tint: red) { p { margin: 0; } }"],
    ["index.html", "<!-- <p style='--tint: red'> -->"],
    ["main.ts", '// node.style.setProperty("--tint", "red");'],
    ["main.ts", 'look.getPropertyValue("--tint");'],
    ["main.ts", `node.style.setProperty(\`--\${name}\`, color);`],
  ] as const) {
    assert.equal(isMissing([source(`tools/clock/${path}`, text)]), true, text);
  }
});

test("a name that is only mentioned is not used", () => {
  const sources = [
    source(page, "/* color: var(--tint) */"),
    source("tools/clock/index.html", "<!-- var(--tint) -->"),
    source("tools/clock/main.ts", '// var(--tint) and tokenOf(node, "tint")\n'),
  ];
  assert.deepEqual(undeclaredVariables(sources, nothing), []);
});

test("the beginning of a comment that never ends hides nothing after it", () => {
  const text = '<input accept="image/*">\n<p style="color: var(--tint)">Noon</p>\n';
  assert.deepEqual(undeclaredVariables([source("tools/clock/index.html", text)], nothing), [
    "tools/clock/index.html:2: --tint",
  ]);
});

test("many comments that never end do not hold up the check", () => {
  const text = "/*a<!--".repeat(100_000);
  const start = performance.now();
  assert.deepEqual(undeclaredVariables([source(page, text)], nothing), []);
  const duration = performance.now() - start;
  assert.ok(duration < 2_000, `looked at after ${duration} ms`);
});

test("a prefix that is put together at run time declares what begins with it", () => {
  const uses = source(page, "p { color: var(--hand-long); margin: var(--handle); }");
  for (const code of [
    `node.style.setProperty(\`--hand-\${name}\`, color);`,
    'node.style.setProperty("--hand-" + name, color);',
    `const colors = { [\`--hand-\${name}\`]: color };`,
    `const rule = \`p { --hand-\${name}: red; }\`;`,
  ]) {
    assert.deepEqual(
      undeclaredVariables([uses, source("tools/clock/main.ts", code)], nothing),
      ["tools/clock/page.css:1: --handle"],
      code,
    );
  }
});

test("what the caller knows counts for every package", () => {
  assert.equal(isMissing([], { colors: ["tint"] }), false);
  assert.equal(isMissing([], { builtAtRunTime: ["tint"] }), false);
  assert.equal(isMissing([], { builtAtRunTime: ["ti*"] }), false);
  const shared = [source("libraries/look/tokens.css", ":root { --tint: red; }")];
  assert.equal(isMissing([], { shared }), false);
});

test("a declaration in another package does not count", () => {
  assert.equal(isMissing([source("tools/lamp/page.css", ":root { --tint: red; }")]), true);
});

test("a name inside a longer name is not mistaken for it", () => {
  for (const text of [
    ":root { --tint-deep: red; }",
    ":root { --under--tint: red; }",
    ".face--tint:hover { color: red; }",
  ]) {
    assert.equal(isMissing([source("tools/clock/face.css", text)]), true, text);
  }
  const longer = source(page, "p { color: var(--tint-deep); }");
  assert.deepEqual(undeclaredVariables([longer], { ...nothing, colors: ["tint"] }), [
    "tools/clock/page.css:1: --tint-deep",
  ]);
});
