import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, type TestContext } from "node:test";

export const scratch = mkdtempSync(join(tmpdir(), "picture-making-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

type StandIn = (words: readonly string[]) => string;

function change(context: TestContext, name: string, value: string): void {
  const before = process.env[name];
  process.env[name] = value;
  context.after(() => {
    if (before === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = before;
    }
  });
}

/**
 * For one test, this computer has these programs and no others, and an empty home. Each runs in a
 * process of its own, so it may use nothing from around it, and prints what it gives. Answers with
 * that home, and with what each program was asked.
 */
export function onlyPrograms(context: TestContext, programs: Readonly<Record<string, StandIn>>) {
  const home = mkdtempSync(join(scratch, "home-"));
  const bin = join(home, "bin");
  mkdirSync(bin);
  const log = (program: string): string => join(home, `${program}.jsonl`);
  for (const [program, answer] of Object.entries(programs)) {
    writeFileSync(log(program), "");
    const code = `#!${process.execPath}
const words = process.argv.slice(2);
process.getBuiltinModule("node:fs").appendFileSync(${JSON.stringify(log(program))}, JSON.stringify(words) + "\\n");
console.log((${answer})(words));
`;
    writeFileSync(join(bin, program), code, { mode: 0o755 });
  }
  change(context, "PATH", bin);
  change(context, "HOME", home);
  change(context, "CODEX_HOME", join(home, ".codex"));
  return {
    home,
    asked: (program: string): string[][] =>
      readFileSync(log(program), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
  };
}
