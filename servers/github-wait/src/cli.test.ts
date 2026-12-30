import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { runCli } from "./cli.ts";
import { createFakeWaitPort } from "./test-support/wait-port.ts";

const TARGET = ["--repo", "acme/demo-app", "--id", "4001"];
const RUN = [...TARGET, "--kind", "run"];

async function run(argv: readonly string[], runStatus?: string) {
  const written = { stdout: "", stderr: "" };
  const { port, calls } = createFakeWaitPort(runStatus === undefined ? {} : { runStatus });
  const exitCode = await runCli(argv, {
    github: port,
    io: {
      stdout: (text) => {
        written.stdout += text;
      },
      stderr: (text) => {
        written.stderr += text;
      },
    },
  });
  return { exitCode, calls, ...written };
}

describe("github-wait CLI", () => {
  it("prints help and the version without waiting", async () => {
    for (const [flag, expected] of [
      ["--help", /Usage:/],
      ["-h", /Usage:/],
      ["--version", /^github-wait \d/],
      ["-V", /^github-wait \d/],
    ] as const) {
      const { exitCode, stdout, calls } = await run([flag]);
      assert.equal(exitCode, 0);
      assert.match(stdout, expected);
      assert.deepEqual(calls, []);
    }
  });

  it("reports a timeout as exit code 124 only on request", async () => {
    const plain = await run(RUN);
    assert.equal(plain.exitCode, 0);
    assert.equal(JSON.parse(plain.stdout).timedOut, true);
    const strict = await run([...RUN, "--fail-on-timeout"]);
    assert.equal(strict.exitCode, 124);
    assert.equal(JSON.parse(strict.stdout).timedOut, true);
    assert.equal((await run([...RUN, "--fail-on-timeout"], "completed")).exitCode, 0);
  });

  it("passes every option on to the wait", async () => {
    const options = ["--event", "one.v1", "--event", "two.v1", "--timeout=45", "--no-status"];
    const { stdout, calls } = await run([...TARGET, "--kind", "pr", ...options]);
    const answer = JSON.parse(stdout);
    assert.equal(answer.timeoutSeconds, 45);
    assert.equal(answer.status, undefined);
    assert.equal(
      calls.at(-1),
      "awaitEvent:https://github.com/acme/demo-app/pull/4001:one.v1,two.v1",
    );
  });

  for (const [name, argv] of [
    ["no arguments", []],
    ["an issue", [...TARGET, "--kind", "issue"]],
    ["an unknown option", [...RUN, "--allow-dispatch"]],
    ["a positional argument", [...RUN, "extra"]],
    ["an option without its value", [...RUN, "--timeout"]],
    ["a timeout that is not a number", [...RUN, "--timeout", "soon"]],
  ] as const) {
    it(`refuses ${name} as a usage error`, async () => {
      const { exitCode, stderr, calls } = await run(argv);
      assert.equal(exitCode, 2);
      assert.equal(JSON.parse(stderr).code, "USAGE");
      assert.deepEqual(calls, []);
    });
  }

  it("stops at SIGTERM with exit code 130", { skip: process.platform === "win32" }, async () => {
    const folder = await mkdtemp(join(tmpdir(), "github-wait-"));
    try {
      const gh = join(folder, "gh");
      await writeFile(
        gh,
        `#!${process.execPath}\nsetTimeout(() => {}, 60_000);\nprocess.kill(process.ppid, "SIGTERM");\n`,
      );
      await chmod(gh, 0o755);
      const child = spawn(
        process.execPath,
        [fileURLToPath(new URL("./cli-bin.ts", import.meta.url)), ...RUN],
        {
          env: { PATH: [folder, process.env["PATH"] ?? ""].join(delimiter) },
          stdio: ["ignore", "ignore", "pipe"],
        },
      );
      let stderr = "";
      child.stderr.on("data", (chunk) => {
        stderr += chunk;
      });
      const [exitCode] = await once(child, "close");
      assert.equal(exitCode, 130);
      assert.equal(JSON.parse(stderr).code, "ABORTED");
    } finally {
      await rm(folder, { recursive: true });
    }
  });
});
