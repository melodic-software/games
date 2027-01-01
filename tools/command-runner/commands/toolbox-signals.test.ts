import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { setTimeout as pause } from "node:timers/promises";

const here = import.meta.dirname;
const scratch = mkdtempSync(join(tmpdir(), "toolbox-signals-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

const env = { ...process.env, XDG_CONFIG_HOME: join(scratch, "person") };
const startCook = [process.execPath, "commands/cook.mjs", "commands"];
const door = (root: string, ...words: string[]): string[] => [
  join(here, "toolbox.ts"),
  "--root",
  root,
  ...words,
];

function addProgram(root: string, name: string, code: string) {
  const home = join(root, "tools", name);
  mkdirSync(join(home, "commands"), { recursive: true });
  const card = { summary: `Cook ${name}`, prevents: ["Burnt fruit."], start: startCook };
  writeFileSync(join(home, "module.json"), JSON.stringify(card));
  writeFileSync(join(home, "commands/cook.mjs"), code);
  return home;
}

const isRunning = (id: number): boolean => {
  try {
    return process.kill(id, 0);
  } catch {
    return false;
  }
};

async function staysRunning(id: number): Promise<boolean> {
  const patience = AbortSignal.timeout(2000);
  const begun = performance.now();
  while (isRunning(id) && !patience.aborted) {
    await pause(20);
  }
  const isStill = isRunning(id);
  if (isStill) {
    const status = readFileSync(`/proc/${id}/status`, "utf8");
    process.stderr.write(`SEEN still there: ${status.replaceAll("\n", "; ").slice(0, 1500)}\n`);
  }
  while (isRunning(id) && performance.now() - begun < 20_000) {
    await pause(20);
  }
  if (performance.now() - begun > 300) {
    process.stderr.write(
      `SEEN gone after ${Math.round(performance.now() - begun)} ms, ${!isRunning(id)}\n`,
    );
  }
  return isStill;
}

const openInTerminal =
  "import os, pty, sys; sys.exit(os.waitstatus_to_exitcode(pty.spawn(sys.argv[1:])))";
const doors = {
  alone: (words: string[]) =>
    spawn(process.execPath, words, { env, stdio: ["pipe", "pipe", "inherit"] }),
  "in a group": (words: string[]) =>
    spawn(process.execPath, words, { env, stdio: ["pipe", "pipe", "inherit"], detached: true }),
  "in a terminal": (words: string[]) => {
    return spawn("python3", ["-Ic", openInTerminal, process.execPath, ...words], {
      env,
      stdio: ["pipe", "pipe", "inherit"],
    });
  },
};
const onLinux = {
  skip:
    process.platform !== "linux" && "Only Linux has this /proc, and Windows has no such terminal",
};

interface Started {
  readonly door: ReturnType<(typeof doors)["alone"]>;
  readonly toolbox: number;
  readonly program: number;
  readonly helper: number;
}

async function tryProgram(
  code: string,
  { through = "alone" }: { through?: keyof typeof doors },
  act: (started: Started) => unknown,
) {
  const root = mkdtempSync(join(scratch, "program-"));
  const waiting = `import { spawn } from "node:child_process";
    const helper = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
    console.log(["started", process.ppid, process.pid, helper.pid].join(" "));
    setInterval(() => {}, 1000);`;
  addProgram(root, "jam", `${code}\n${waiting}`);
  const opened = doors[through](door(root, "jam"));
  let said = "";
  const closed = once(opened, "close");
  const started = Promise.withResolvers<number[]>();
  opened.stdout.setEncoding("utf8").on("data", (text) => {
    said += text;
    const ids = /started (\d+) (\d+) (\d+)\r?\n/.exec(said);
    if (ids) {
      started.resolve(ids.slice(1).map(Number));
    }
  });
  const [toolbox = 0, program = 0, helper = 0] = await Promise.race([
    started.promise,
    closed.then(() => assert.fail(`The program did not start: ${said}`)),
  ]);
  try {
    await act({ door: opened, toolbox, program, helper });
    const [status] = await Promise.race([closed, pause(10_000, ["it still runs"], { ref: false })]);
    const left = { program: await staysRunning(program), helper: await staysRunning(helper) };
    return { status, heard: said.match(/clean\w*/g), left };
  } finally {
    for (const id of [toolbox, program, helper].filter(isRunning)) {
      process.kill(id, "SIGKILL");
    }
  }
}
const nothing = { program: false, helper: false };

const cleaningUpAfter = (signal: NodeJS.Signals): string => `process.on("${signal}", () => {
  console.log("cleaning");
  setTimeout(() => { console.log("clean"); process.exit(5); }, 400);
});`;
const heardOnce = { status: 5, heard: ["cleaning", "clean"], left: nothing };

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT"] as const) {
  const code = cleaningUpAfter(signal);
  for (const through of ["alone", "in a terminal"] as const) {
    const options = through === "alone" ? {} : onLinux;
    test(`a program hears a ${signal} that only the toolbox got, ${through}`, options, async () => {
      const send = ({ toolbox }: Started) => process.kill(toolbox, signal);
      assert.deepEqual(await tryProgram(code, { through }, send), heardOnce);
    });
  }

  test(`a program hears a ${signal} to the whole group of the toolbox once`, async () => {
    const send = async ({ toolbox }: Started) => {
      process.kill(toolbox, "SIGSTOP");
      process.kill(-toolbox, signal);
      await pause(100);
      process.kill(toolbox, "SIGCONT");
    };
    assert.deepEqual(await tryProgram(code, { through: "in a group" }, send), heardOnce);
  });
}

test("a program hears Ctrl+C in a terminal once", onLinux, async () => {
  const press = ({ door }: Started) => door.stdin.write("\x03");
  const code = cleaningUpAfter("SIGINT");
  assert.deepEqual(await tryProgram(code, { through: "in a terminal" }, press), heardOnce);
});

test("a program hears that its terminal has another size", async () => {
  const send = ({ toolbox }: Started) => process.kill(toolbox, "SIGWINCH");
  const { heard } = await tryProgram(cleaningUpAfter("SIGWINCH"), {}, send);
  assert.deepEqual(heard, heardOnce.heard);
});

test("a program stops and goes on together with the toolbox", onLinux, async () => {
  const seen: string[] = [];
  const stateOf = (id: number) => /\) (\w)/.exec(readFileSync(`/proc/${id}/stat`, "utf8"))?.[1];
  await tryProgram("", {}, async ({ toolbox, program, helper }) => {
    const ids = [toolbox, program, helper];
    const waitUntil = async (isStopped: boolean) => {
      const patience = AbortSignal.timeout(5000);
      while (!patience.aborted && ids.some((id) => (stateOf(id) === "T") !== isStopped)) {
        await pause(20);
      }
      seen.push(ids.map((id) => (stateOf(id) === "T" ? "stopped" : "going")).join(" "));
    };
    process.kill(toolbox, "SIGTSTP");
    await waitUntil(true);
    process.kill(toolbox, "SIGCONT");
    await waitUntil(false);
    process.kill(toolbox, "SIGTERM");
  });
  assert.deepEqual(seen, ["stopped stopped stopped", "going going going"]);
});

test("a program that a signal ended gives the exit code that a shell would give", async () => {
  const send = ({ toolbox }: Started) => process.kill(toolbox, "SIGTERM");
  assert.deepEqual(await tryProgram("", {}, send), { status: 143, heard: null, left: nothing });
});

test("what a program left running ends after it", async () => {
  const code = 'process.on("SIGUSR2", () => process.exit(4));';
  const send = ({ program }: Started) => process.kill(program, "SIGUSR2");
  assert.deepEqual(await tryProgram(code, {}, send), { status: 4, heard: null, left: nothing });
});

test("a program does not outlive a toolbox that was killed, also when it does not listen", async () => {
  for (const code of ["", 'process.on("SIGTERM", () => {});']) {
    const send = ({ toolbox }: Started) => process.kill(toolbox, "SIGKILL");
    assert.deepEqual((await tryProgram(code, {}, send)).left, nothing);
  }
});
