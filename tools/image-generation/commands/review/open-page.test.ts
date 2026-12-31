import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as pause } from "node:timers/promises";

import { openForPerson } from "@melodic-software/local-web-server";

import { coloredRound } from "../../node/fixtures/colored-rounds.ts";
import { onlyPrograms, scratch } from "../../node/fixtures/only-programs.ts";
import { askForPicks } from "../../node/review/ask-for-picks.ts";

const onLinux = {
  skip: process.platform !== "linux" && "The stand-in takes the place of xdg-open",
};
const byHand = "The page did not open by itself, so open it by hand.";
const pair = coloredRound("copper-meadow-1", { ink: "teal", chalk: "peru" });

/** For one test, this is neither CI nor a test, as far as the opener can tell. */
function asForAPerson(context: TestContext, names = ["CI", "NODE_TEST_CONTEXT"]): void {
  for (const name of names) {
    const before = process.env[name];
    delete process.env[name];
    context.after(() => {
      if (before !== undefined) {
        process.env[name] = before;
      }
    });
  }
}

async function until(isSo: () => boolean): Promise<void> {
  while (!isSo()) {
    await pause(10);
  }
}

/** Starts to ask for picks, and gives what was said and the way to finish the page. */
function ask(context: TestContext, openPage?: boolean) {
  const said: string[] = [];
  context.mock.method(console, "error", (words: string) => said.push(words));
  let isOver = false;
  const picks = join(scratch, "opened");
  const ending = askForPicks({
    ...{ rounds: [pair], picks, by: "test", port: 0 },
    ...(openPage !== undefined && { openPage }),
  }).finally(() => {
    isOver = true;
  });
  const address = (): string => /http:\S+/.exec(said[0] ?? "")?.[0] ?? "";
  const finish = async (): Promise<void> => {
    await until(() => address() !== "");
    assert.equal(isOver, false, "it still waits for the picks");
    const round = await fetch(new URL("rounds", address()));
    const { rounds } = (await round.json()) as {
      rounds: { pictures: { mark: string }[] }[];
    };
    const pictures = rounds[0]?.pictures.map(({ mark }, index) => ({
      ...{ mark, note: "" },
      verdict: index === 0 ? "best" : "no",
    }));
    const headers = {
      "content-type": "application/json",
      origin: new URL(address()).origin,
    };
    for (const [path, body] of [
      [`picks/${pair.name}`, { pictures, remark: "" }],
      ["finish", {}],
    ] as const) {
      const sent = { method: "POST", headers, body: JSON.stringify(body) };
      assert.equal((await fetch(new URL(path, address()), sent)).status, 200);
    }
    await ending;
  };
  return { said, address, finish };
}

test(
  "the address is handed to xdg-open once, as one argument, and still printed",
  onLinux,
  async (context) => {
    const { asked } = onlyPrograms(context, { "xdg-open": () => "" });
    asForAPerson(context);
    const { said, address, finish } = ask(context);
    await until(() => asked("xdg-open").length > 0);
    await finish();
    assert.match(said[0] ?? "", /^Open http:\/\/127\.0\.0\.1:\d+\/ and pick\./);
    assert.deepEqual(asked("xdg-open"), [[address()]]);
    assert.equal(said.length, 1);
  },
);

for (const [trouble, programs] of [
  ["is missing", {}],
  ["fails", { "xdg-open": () => process.exit(3) }],
] as const) {
  test(
    `an opener that ${trouble} leaves the page to be opened by hand`,
    onLinux,
    async (context) => {
      onlyPrograms(context, programs);
      asForAPerson(context);
      const { said, finish } = ask(context);
      await until(() => said.length > 1);
      await finish();
      assert.deepEqual(said.slice(1), [byHand]);
    },
  );
}

test("an opener that hangs is not waited for, and not stopped", onLinux, async (context) => {
  const { home, asked } = onlyPrograms(context, {
    "xdg-open": () => {
      setInterval(() => undefined, 1000);
      const fs = process.getBuiltinModule("node:fs");
      fs.writeFileSync(`${process.env["HOME"]}/pid`, String(process.pid));
      return "";
    },
  });
  const pid = (): number => Number(readFileSync(join(home, "pid"), "utf8"));
  context.after(() => process.kill(pid(), "SIGKILL"));
  asForAPerson(context);
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { said, finish } = ask(context);
  // Why: the timers of the test are mocked, so this waits on turns of the event loop instead.
  const turns = async (isSo: () => boolean): Promise<void> => {
    while (!isSo()) {
      await new Promise(setImmediate);
    }
  };
  await turns(() => asked("xdg-open").length > 0 && said.length > 0);
  context.mock.timers.tick(10_000);
  await turns(() => said.length > 1);
  context.mock.timers.reset();
  await finish();
  assert.deepEqual(said.slice(1), [byHand]);
  assert.equal(process.kill(pid(), 0), true);
});

for (const [why, openPage, kept] of [
  ["openPage is false", false, ["CI", "NODE_TEST_CONTEXT"]],
  ["it runs in CI", undefined, ["NODE_TEST_CONTEXT"]],
  ["it runs in a test", undefined, ["CI"]],
] as const) {
  test(`no window opens when ${why}`, onLinux, async (context) => {
    const { asked } = onlyPrograms(context, { "xdg-open": () => "" });
    asForAPerson(context, [...kept]);
    if (why === "it runs in CI") {
      const before = process.env["CI"];
      process.env["CI"] = "true";
      context.after(() => {
        if (before === undefined) {
          delete process.env["CI"];
        } else {
          process.env["CI"] = before;
        }
      });
    }
    const { said, finish } = ask(context, openPage);
    await finish();
    assert.deepEqual(asked("xdg-open"), []);
    assert.equal(said.length, 1);
  });
}

test("only an address that a local server made is opened", async () => {
  for (const address of [
    "https://127.0.0.1:4640/",
    "http://example.com:80/",
    "http://127.0.0.1.example.com:80/",
    "http://127.0.0.1:4640/?a=1&b=2",
    "file:///etc/passwd",
    "--help",
  ]) {
    await assert.rejects(openForPerson({ address }), /local server/, address);
  }
});
