import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";

import { commandPromptThatSays } from "./fixtures/other-computer.ts";

const ask = `const { browserForThisComputer } = await import(${JSON.stringify(import.meta.resolve("./browsers.ts"))});
const { whyNotHere } = await import(${JSON.stringify(import.meta.resolve("./browsers/windows-chrome.ts"))});
console.log(JSON.stringify({ name: await browserForThisComputer(), reason: whyNotHere() }));`;

const commandPrompt = commandPromptThatSays("$PWD");
const notInstalled = "Chrome is not installed on Windows. Install it, or choose another browser.";

interface Answer {
  readonly name: string;
  readonly reason?: string;
  readonly asked: string;
}

function askOn(programs: Readonly<Record<string, string>>, question = ask, runner = {}): Answer {
  using cleanUp = new DisposableStack();
  const folder = mkdtempSync(join(tmpdir(), "computer-"));
  cleanUp.defer(() => rmSync(folder, { recursive: true, force: true }));
  const asked = join(folder, "asked");
  for (const [name, does] of Object.entries({ wslpath: 'echo "$2"', ...programs })) {
    const script = `#!/bin/sh\n${does.replace("ASKED", asked)}\n`;
    writeFileSync(join(folder, name), script, { mode: 0o755 });
  }
  const { stdout, stderr } = spawnSync(
    process.execPath,
    ["--input-type=module", "--eval", question],
    {
      env: { ...process.env, ...runner, PATH: [folder, "/usr/bin", "/bin"].join(delimiter) },
      encoding: "utf8",
    },
  );
  assert.ok(stdout, stderr);
  return { ...JSON.parse(stdout), asked: existsSync(asked) ? readFileSync(asked, "utf8") : "" };
}

test("Chrome on Windows is chosen where it is installed, and only looked for", () => {
  const { name, reason, asked } = askOn({
    "cmd.exe": commandPrompt,
    "pwsh.exe": 'echo "$@" >> "ASKED"; echo "C:\\\\chrome.exe"',
  });
  assert.equal(name, "windows-chrome", reason);
  assert.match(asked, /^Find-Program 'chrome\.exe' 'Chrome'$/m);
  assert.doesNotMatch(asked, /Start-Process|-File|msedge/);
});

const others = {
  "no Windows": { programs: {}, reason: /cmd\.exe is not on PATH/ },
  "a Windows without Chrome": {
    programs: { "cmd.exe": commandPrompt, "pwsh.exe": `echo "${notInstalled}" >&2` },
    reason: /^Chrome is not installed on Windows\./,
  },
  "a Windows that this shell may not reach": {
    programs: { "cmd.exe": "exit 1", "pwsh.exe": "exit 1" },
    reason: /probably because of a sandbox/,
  },
  "a Windows whose PowerShell says nothing": {
    programs: { "cmd.exe": commandPrompt, "pwsh.exe": "exit 1" },
    reason: /^Chrome was not found on Windows\.$/,
  },
};
for (const [computer, { programs, reason }] of Object.entries(others)) {
  test(`Chromium of this computer is chosen on ${computer}, and the reason is known`, () => {
    const answer = askOn(programs);
    assert.equal(answer.name, "local-chromium");
    assert.match(answer.reason ?? "", reason);
  });
}

test("The profile of José was looked for in a folder that does not exist.", () => {
  const { name } = askOn(
    { "cmd.exe": commandPromptThatSays("$PWD\nD:/José"), "pwsh.exe": "exit 1" },
    `const { findWindows } = await import(${JSON.stringify(import.meta.resolve("./browsers/windows-host/launcher.ts"))});
console.log(JSON.stringify({ name: findWindows().localFolder }));`,
  );
  assert.equal(name, "D:/José");
});

const realPowerShell = (process.env["PATH"] ?? "")
  .split(delimiter)
  .map((folder) => join(folder, "pwsh"))
  .find((path) => existsSync(path));

test("a real PowerShell understands the question", {
  skip: !realPowerShell && "PowerShell is absent from PATH",
}, () => {
  const { reason } = askOn({
    "cmd.exe": commandPrompt,
    "pwsh.exe": `exec "${realPowerShell}" "$@"`,
  });
  assert.equal(reason, notInstalled);
});

const openEdge = `const { browserNamed } = await import(${JSON.stringify(import.meta.resolve("./browsers.ts"))});
await using cleanUp = new AsyncDisposableStack();
const reason = await (await browserNamed("windows-edge")).open(cleanUp).then(
  () => "It opened.",
  ({ exitCode, message }) => exitCode + " " + message,
);
console.log(JSON.stringify({ name: "windows-edge", reason }));`;

for (const [place, runner] of [
  ["on this computer", undefined],
  ["on a runner of our own", "self-hosted"],
  ["on a Linux that says it is a machine of GitHub", "github-hosted"],
] as const) {
  test(`Edge signed a new profile in with the account of Windows, ${place}.`, {
    skip: process.platform === "win32" && "This is not WSL",
  }, () => {
    const note = 'echo "$@" >> "ASKED"';
    const { reason, asked } = askOn(
      { "cmd.exe": note, "pwsh.exe": note, wslpath: note },
      openEdge,
      { RUNNER_ENVIRONMENT: runner },
    );
    assert.match(reason ?? "", /^3 Edge opens only on a Windows machine of GitHub/);
    assert.equal(asked, "");
  });
}
