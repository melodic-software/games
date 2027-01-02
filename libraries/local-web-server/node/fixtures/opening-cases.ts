import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as pause } from "node:timers/promises";

import words from "../local-web-server.en.json" with { type: "json" };

export interface Started {
  readonly said: () => readonly string[];
  readonly finish: () => Promise<void>;
}

export interface ToolWithPage {
  readonly start: (context: TestContext, openBrowser?: boolean) => Started | Promise<Started>;
  readonly runsInThisProcess: boolean;
}

function changeEnvironmentForOneTest(
  context: TestContext,
  changes: Readonly<Record<string, string | undefined>>,
): void {
  const set = (name: string, value: string | undefined): void => {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  };
  for (const [name, value] of Object.entries(changes)) {
    const before = process.env[name];
    context.after(() => set(name, before));
    set(name, value);
  }
}

const forAPerson = { CI: undefined, NODE_TEST_WORKER_ID: undefined };

const openers = {
  opens: "",
  fails: "process.exit(3);",
  hangs: "setInterval(() => undefined, 1000);",
  missing: undefined,
};

function standInOpener(context: TestContext, behavior: keyof typeof openers) {
  const folder = mkdtempSync(join(tmpdir(), "stand-in-opener-"));
  const log = join(folder, "asked.jsonl");
  writeFileSync(log, "");
  const asked = (): { words: string[]; pid: number }[] =>
    readFileSync(log, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  context.after(() => {
    if (behavior === "hangs") {
      for (const { pid } of asked()) {
        process.kill(pid, "SIGKILL");
      }
    }
    rmSync(folder, { recursive: true, force: true });
  });
  const program = join(folder, "xdg-open");
  const body = openers[behavior];
  if (body !== undefined) {
    const code = `#!${process.execPath}
const line = JSON.stringify({ words: process.argv.slice(2), pid: process.pid });
process.getBuiltinModule("node:fs").appendFileSync(${JSON.stringify(log)}, line + "\\n");
${body}
`;
    writeFileSync(program, code, { mode: 0o755 });
  }
  changeEnvironmentForOneTest(context, { PATH: folder });
  return { asked, program };
}

async function until(isSo: () => boolean, areTimersMocked = false): Promise<void> {
  while (!isSo()) {
    await (areTimersMocked ? new Promise(setImmediate) : pause(10));
  }
}

const addressIn = (said: readonly string[]): string | undefined =>
  /http:\/\/[\w.:-]+\//.exec(said.join("\n"))?.[0];

export function reachableIn(said: readonly string[]): URL {
  const address = new URL(addressIn(said) ?? "");
  address.hostname = "127.0.0.1";
  return address;
}

const isToldByHand = (said: readonly string[]): boolean =>
  said.some((line) => line.includes(words.openByHand));

export function testOpeningThePage({ start, runsInThisProcess }: ToolWithPage): void {
  const onLinux = {
    skip: process.platform !== "linux" && "The stand-in takes the place of xdg-open",
    timeout: 60_000,
  };

  test(
    "the address is handed over once, as one argument, and printed",
    onLinux,
    async (context) => {
      const { asked } = standInOpener(context, "opens");
      changeEnvironmentForOneTest(context, forAPerson);
      const { said, finish } = await start(context, true);
      await until(() => asked().length > 0 && addressIn(said()) !== undefined);
      await finish();
      assert.deepEqual(
        asked().map((one) => one.words),
        [[addressIn(said())]],
      );
      assert.ok(said().includes(addressIn(said()) ?? ""), "the address has a line of its own");
      assert.equal(isToldByHand(said()), false);
    },
  );

  for (const behavior of ["missing", "fails"] as const) {
    test(
      `an opener that ${behavior === "fails" ? "fails" : "is missing"} leaves the page to be opened by hand`,
      onLinux,
      async (context) => {
        standInOpener(context, behavior);
        changeEnvironmentForOneTest(context, forAPerson);
        const { said, finish } = await start(context, true);
        await until(() => isToldByHand(said()));
        assert.ok(addressIn(said()));
        await finish();
      },
    );
  }

  test("an opener that hangs is not waited for, and not stopped", onLinux, async (context) => {
    const { asked } = standInOpener(context, "hangs");
    changeEnvironmentForOneTest(context, forAPerson);
    if (runsInThisProcess) {
      context.mock.timers.enable({ apis: ["setTimeout"] });
    }
    const { said, finish } = await start(context, true);
    await until(() => asked().length > 0 && addressIn(said()) !== undefined, runsInThisProcess);
    if (runsInThisProcess) {
      context.mock.timers.tick(10_000);
    }
    await until(() => isToldByHand(said()), runsInThisProcess);
    if (runsInThisProcess) {
      context.mock.timers.reset();
    }
    await finish();
    assert.equal(asked().length, 1);
    assert.equal(process.kill(asked()[0]?.pid ?? 0, 0), true);
  });

  test("an opener that hangs does not hold up the end of the tool", onLinux, async (context) => {
    const { asked } = standInOpener(context, "hangs");
    changeEnvironmentForOneTest(context, forAPerson);
    const { said, finish } = await start(context, true);
    await until(() => asked().length > 0 && addressIn(said()) !== undefined);
    await finish();
    assert.equal(isToldByHand(said()), false);
  });

  for (const [why, openBrowser, environment] of [
    ["nobody asks for it", undefined, forAPerson],
    ["openBrowser is false", false, forAPerson],
    ["it runs in CI", true, { ...forAPerson, CI: "true" }],
    ["it runs in a test", true, { CI: undefined }],
  ] as const) {
    test(`no window opens when ${why}`, onLinux, async (context) => {
      const { asked, program } = standInOpener(context, "opens");
      changeEnvironmentForOneTest(context, environment);
      const { said, finish } = await start(context, openBrowser);
      await until(() => addressIn(said()) !== undefined);
      await finish();
      const control = ["started after the tool has ended"];
      execFileSync(program, control);
      assert.deepEqual(
        asked().map((one) => one.words),
        [control],
      );
      assert.equal(isToldByHand(said()), false);
      assert.equal(
        said().find((line) => line.includes("http://")),
        addressIn(said()),
      );
    });
  }
}
