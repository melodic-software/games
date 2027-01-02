import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const [, , state = ""] = process.argv;
const file = "tools/screen-feedback/node/marks-on-a-model.browser.test.ts";
const own = readFileSync(file, "utf8");
const line = "      assert.ok(farOff.length > 10";
writeFileSync(
  file,
  own.replace(
    line,
    `      process.stdout.write(\`FRAMES \${farOff.length} \${Math.max(...farOff)}\\n\`);\n${line}`,
  ),
);
for (let round = 1; round <= 12; round += 1) {
  const words = [
    "--test",
    "--test-reporter=spec",
    "--test-name-pattern=in each frame of a moving",
    file,
  ];
  const { stdout } = spawnSync(process.execPath, words, { encoding: "utf8" });
  const told = stdout.split("\n").filter((one) => /FRAMES|[✔✖] in each/.test(one));
  process.stdout.write(`${state} ${round}: ${told.join(" | ")}\n`);
}
