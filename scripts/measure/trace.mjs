import { readFileSync, writeFileSync } from "node:fs";

const [what, slow] = process.argv.slice(2);
function change(file, edits) {
  let text = readFileSync(file, "utf8");
  for (const [before, after] of edits) {
    if (!text.includes(before)) {
      throw new Error(`${file} has no ${before}`);
    }
    text = text.replace(before, () => after);
  }
  writeFileSync(file, text);
}
if (what === "deliveries") {
  change("node/deliveries.test.ts", [
    [
      "beforeEach(() => {",
      "let testNow = 0;\nconst firstTest = new Map<string, number>();\nbeforeEach(() => {\n  testNow += 1;",
    ],
    [
      "    await setImmediate();\n    const answer",
      `    firstTest.set(name, firstTest.get(name) ?? testNow);
    for (let step = 0; step < ${slow ?? 1}; step += 1) {
      await setImmediate();
    }
    if (firstTest.get(name) !== testNow) {
      process.stdout.write(\`LEAK from test \${firstTest.get(name)} into test \${testNow}\\n\`);
    }
    const answer`,
    ],
  ]);
} else {
  const log = (words) => `appendFileSync("/tmp/trace.txt", \`\${Date.now()} ${words}\\n\`);`;
  change("node/page-events.ts", [
    [
      "import type { Page,",
      'import { appendFileSync } from "node:fs";\nimport { setTimeout as pause } from "node:timers/promises";\nimport type { Page,',
    ],
    ["      const said = exception", `      ${log("error arrived")}\n      const said = exception`],
    [
      '      tell({ name: "pageErrors"',
      `      await pause(${slow ?? 0});\n      ${log("error told")}\n      tell({ name: "pageErrors"`,
    ],
  ]);
  change("node/answer-settings.ts", [
    ["import ", 'import { appendFileSync } from "node:fs";\nimport '],
    [
      "      const kept = settings.set(",
      `      ${log("a setting")}\n      const kept = settings.set(`,
    ],
  ]);
}
