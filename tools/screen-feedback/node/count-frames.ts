import { execFile } from "node:child_process";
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
const words = [
  "--test",
  "--test-reporter=spec",
  "--test-name-pattern=in webkit in each frame",
  file,
];
const count = (): Promise<string> =>
  new Promise((resolve) => {
    execFile(process.execPath, words, { encoding: "utf8" }, (_error, stdout) => {
      resolve(
        stdout
          .split("\n")
          .filter((one) => /FRAMES|[✔✖] in each/.test(one))
          .slice(0, 2)
          .join(" | "),
      );
    });
  });
for (let round = 1; round <= 6; round += 1) {
  const told = await Promise.all([count(), count(), count(), count()]);
  process.stdout.write(told.map((one) => `${state} ${round}: ${one}\n`).join(""));
}
