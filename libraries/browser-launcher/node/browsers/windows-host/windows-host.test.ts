import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  globSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test, { type TestContext } from "node:test";

import { addressOnWindows } from "./launcher.ts";

const folder = import.meta.dirname;
const chromium = readFileSync(join(folder, "run-chromium.ps1"), "utf8");
const shortcuts = readFileSync(join(folder, "restore-shortcuts.ps1"), "utf8");

test("Chromium uses its run's profile for launch and registry cleanup", () => {
  assert.doesNotMatch(chromium, /\$profileName\s*=\s*['"]Agents['"]|--profile-directory=Agents/i);
  assert.match(chromium, /\$profilePrefix\s*=\s*'Agents'/);
  assert.match(chromium, /function Get-ProfileName[^}]*Split-Path \$RunFolder -Leaf/);
  assert.match(chromium, /"\$profilePrefix-\$safe"/);
  assert.match(chromium, /\$profileName\s*=\s*Get-ProfileName \$PSScriptRoot/);
  assert.match(chromium, /PreferenceMACs\\\$profileName/);
});

test("only the relay and the holder of a window write to a pipe that its reader can close", () => {
  const writers = globSync("**/*.ps1", { cwd: folder }).filter((file) =>
    /OpenStandardOutput|\[Console\]::(?:Out|Write)|Write-(?:Host|Output)/i.test(
      readFileSync(join(folder, file), "utf8"),
    ),
  );
  assert.deepEqual(writers.toSorted(), ["hold-window.ps1", "relay.ps1"]);
  const holder = readFileSync(join(folder, "hold-window.ps1"), "utf8");
  assert.match(holder, /\} finally \{\s*foreach \(\$target in \$own\)[\s\S]*Target\.closeTarget/);
  const relay = readFileSync(join(folder, "relay.ps1"), "utf8");
  assert.doesNotMatch(relay, /Start-Process|restore-shortcuts|end-of-run/i);
});

test("the named mutex covers shared state even after abandonment", () => {
  assert.match(shortcuts, /\$shellMutexName = '[^']+'/);
  assert.match(shortcuts, /\$shellMutexMilliseconds = [1-9]\d+/);
  assert.match(shortcuts, /\[Threading\.Mutex\]::new\(\$false, \$shellMutexName\)/);
  assert.match(shortcuts, /\.WaitOne\(\$shellMutexMilliseconds\)/);
  assert.match(shortcuts, /catch \[Threading\.AbandonedMutexException\]/);
  assert.match(shortcuts, /finally\s*\{\s*\$mutex\.ReleaseMutex\(\)/);
  assert.match(shortcuts, /finally\s*\{\s*\$mutex\.Dispose\(\)/);
  assert.match(shortcuts, /function Invoke-RunState[^}]*Invoke-ShellTurn/);
});

test("only the last Edge owner can remove PrefsEnclave values", () => {
  assert.match(chromium, /if \(\$isEdge\) \{ Save-EdgeMark \}/);
  assert.match(chromium, /finally\s*\{\s*try\s*\{\s*if \(\$isEdge\) \{ Restore-EdgeMark \}/);
  const removal = /Remove-ItemProperty\b/g;
  assert.equal([...chromium.matchAll(removal)].length, 1);
  assert.match(
    chromium,
    /function Restore-EdgeMark[^}]*Invoke-RunState [^}]*-Leaving[^}]*if \(\$state\.Runs\.Count -eq 0\)[\s\S]*?Remove-ItemProperty -LiteralPath \$edgeMarks/,
  );
});

const limitMilliseconds = 30_000;
const shellBinary = (process.env.PATH ?? "")
  .split(delimiter)
  .flatMap((dir) => ["pwsh", "pwsh.exe"].map((name) => join(dir, name)))
  .find((candidate) => existsSync(candidate));

function run(script: string, env = process.env) {
  assert.ok(shellBinary, "PowerShell must exist on PATH for this test");
  return spawnSync(
    shellBinary,
    ["-NoProfile", "-Command", `$ErrorActionPreference = 'Stop'\n${script}`],
    { cwd: folder, encoding: "utf8", env, timeout: limitMilliseconds },
  );
}

function output(result: ReturnType<typeof run>): string {
  if (result.error) {
    throw result.error;
  }
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

const requiresPowerShell = { skip: !shellBinary && "PowerShell is absent from PATH" };

function loadChromium(): string {
  assert.match(chromium, /if \(\$MyInvocation.InvocationName -eq '\.'\) \{ return \}/);
  return ". ./run-chromium.ps1";
}

test("PowerShell parses the Windows host scripts", requiresPowerShell, () => {
  output(
    run(`
      foreach ($script in 'run-chromium.ps1', 'restore-shortcuts.ps1', 'hold-window.ps1') {
        $errors = $null
        [void][Management.Automation.Language.Parser]::ParseFile(
          (Resolve-Path $script).Path, [ref]$null, [ref]$errors)
        if ($errors) { throw ($errors -join [Environment]::NewLine) }
      }
    `),
  );
});

test(
  "only a person's browser is visible, and each has a profile of its run",
  requiresPowerShell,
  () => {
    const wordsWith = (mode: string): string[] =>
      output(run(`${loadChromium()}\nGet-BrowserWord 'runs/capture-42-first' ${mode}`)).split(
        /\r?\n/,
      );
    const forProgram = wordsWith("");
    const forPerson = wordsWith("-Visible");
    assert.ok(forProgram.includes("--headless=new"));
    assert.ok(!forPerson.some((word) => /headless|mute/.test(word)));
    for (const words of [forProgram, forPerson]) {
      assert.ok(words.includes("--profile-directory=Agents-capture-42-first"));
      assert.ok(
        words.some((word) =>
          /^--user-data-dir="runs[\\/]capture-42-first[\\/]profile"$/.test(word),
        ),
      );
    }
  },
);

test("the sanitized leaf keeps distinct registry names", requiresPowerShell, () => {
  const names = output(
    run(`
      ${loadChromium()}
      Get-ProfileName 'parent folder/capture-42-first'
      Get-ProfileName 'parent folder/capture-42-second'
      Get-ProfileName 'parent folder/capture-42-a b'
      Get-ProfileName 'parent folder/capture-42-a?b'
      Get-ProfileName 'parent folder/capture-42-FIRST'
    `),
  ).split(/\r?\n/);
  assert.equal(names.length, 5);
  assert.equal(names[0], "Agents-capture-42-first");
  for (const name of names) {
    assert.match(name, /^Agents-[a-z0-9_-]+$/i);
  }
  assert.equal(new Set(names.map((name) => name.toLowerCase())).size, names.length);
});

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "shell-files-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const base = join(root, "Microsoft", "Windows");
  const jumps = join(base, "Recent", "CustomDestinations");
  mkdirSync(jumps, { recursive: true });
  const state = join(root, "baseline.json");
  const env = {
    ...process.env,
    APPDATA: root,
    LOCALAPPDATA: root,
    SHELL_BASE: base,
    SHELL_STATE: state,
    SHELL_MUTEX: `AgentBrowserTest-${randomUUID()}`,
    JUMP_LIST: join(jumps, "user.customDestinations-ms"),
  };
  const execute = (code: string): string => output(run(`${loadShell}\n${code}`, env));
  return { execute, state, list: env.JUMP_LIST, jumps };
}

const loadShell = `
  . ./restore-shortcuts.ps1 -BasePath $env:SHELL_BASE -StatePath $env:SHELL_STATE
  $shellMutexName = $env:SHELL_MUTEX
`;

test("another process can enter only after the shell turn ends", requiresPowerShell, (t) => {
  const { execute } = fixture(t);
  const result = execute(`
    $probe = @'
      $ErrorActionPreference = 'Stop'
      ${loadShell}
      $shellMutexMilliseconds = 0
      try { Invoke-ShellTurn { 'entered' } }
      catch {
        if ($_.Exception.Message -notlike 'No turn*') { throw }
        'blocked'
      }
'@
    Invoke-ShellTurn { & pwsh -NoProfile -Command $probe }
    & pwsh -NoProfile -Command $probe
  `);
  assert.deepEqual(result.split(/\r?\n/), ["blocked", "entered"]);
});

const clean = Buffer.from([0, 255, 1, 42, 0]);
const startFirst = String.raw`
  $script:shellRunName = 'capture-11-first'
  Save-ShellFile
  [IO.File]::WriteAllText($env:JUMP_LIST, 'runs\capture-11-first\profile')
`;
const startSecond = String.raw`
  $script:shellRunName = 'capture-22-second'
  Save-ShellFile
  $path = [Text.Encoding]::Unicode.GetBytes('runs\capture-22-second\profile')
  [IO.File]::WriteAllBytes($env:JUMP_LIST, [byte[]]@(0xff) + $path)
`;

test("a second process recovers the clean jump list", requiresPowerShell, (t) => {
  const { execute, state, list } = fixture(t);
  writeFileSync(list, clean);
  const saved = execute(`
    ${startFirst}
    $second = @'
      $ErrorActionPreference = 'Stop'
      ${loadShell}
      # Why: on Unix, separate PowerShell processes can report different ticks for the same start.
      if (-not $IsWindows) {
        $state = ConvertFrom-Json ([IO.File]::ReadAllText($env:SHELL_STATE)) -AsHashtable
        $first = $state.Runs.'capture-11-first'
        $first.Started = (Get-Process -Id $first.Pid).StartTime.ToUniversalTime().Ticks
        [IO.File]::WriteAllText($env:SHELL_STATE, (ConvertTo-Json $state))
      }
      ${startSecond}
      Restore-ShellFile
'@
    & pwsh -NoProfile -Command $second
    if ($LASTEXITCODE) { throw 'Second owner failed' }
    [Convert]::ToBase64String([IO.File]::ReadAllBytes($env:JUMP_LIST))
    Restore-ShellFile
  `);
  assert.equal(saved, clean.toString("base64"));
  assert.deepEqual(readFileSync(list), clean);
  assert.equal(existsSync(state), false);
});

test("the first owner can leave before the second restores", requiresPowerShell, (t) => {
  const { execute, state, list } = fixture(t);
  writeFileSync(list, clean);
  execute(`
    ${startFirst}
    ${startSecond}
    $script:shellRunName = 'capture-11-first'
    Restore-ShellFile
    if (-not [IO.File]::Exists($env:JUMP_LIST)) { throw 'Lost the user file' }
    $script:shellRunName = 'capture-22-second'
    Restore-ShellFile
  `);
  assert.deepEqual(readFileSync(list), clean);
  assert.equal(existsSync(state), false);
});

test("after a crash only dirty jump lists keep their baseline", requiresPowerShell, (t) => {
  const { execute, state, list, jumps } = fixture(t);
  const edited = join(jumps, "edited");
  const removed = join(jumps, "removed");
  for (const file of [list, edited, removed]) {
    writeFileSync(file, clean);
  }
  execute(startFirst);
  writeFileSync(edited, "user edit");
  rmSync(removed);
  execute(`
    ${startSecond}
    foreach ($name in 'edited', 'removed') {
      [IO.File]::Copy($env:JUMP_LIST, (Join-Path (Split-Path $env:JUMP_LIST) $name), $true)
    }
    Restore-ShellFile
  `);
  assert.deepEqual(readFileSync(list), clean);
  assert.equal(readFileSync(edited, "utf8"), "user edit");
  assert.equal(existsSync(removed), false);
  assert.equal(existsSync(state), false);
});

test("saving the state never changes the earlier file in place", requiresPowerShell, (t) => {
  const { execute, state, list } = fixture(t);
  writeFileSync(list, clean);
  execute(startFirst);
  const earlier = readFileSync(state, "utf8");
  const linked = `${state}.linked`;
  linkSync(state, linked);
  execute(startSecond);
  assert.notEqual(readFileSync(state, "utf8"), earlier);
  assert.equal(readFileSync(linked, "utf8"), earlier);
});

test("a reused PID cannot keep a dead owner registered", requiresPowerShell, (t) => {
  const { execute, state, list } = fixture(t);
  writeFileSync(list, clean);
  execute(`
    $started = (Get-Process -Id $PID).StartTime.ToUniversalTime().Ticks
    $stale = @{ Pid = $PID; Started = $started - 1 }
    $baseline = @{ Runs = @{ stale = $stale }; Files = @{} }
    [IO.File]::WriteAllText($env:SHELL_STATE, (ConvertTo-Json $baseline))
    ${startFirst}
    Restore-ShellFile
  `);
  assert.deepEqual(readFileSync(list), clean);
  assert.equal(existsSync(state), false);
});

test("only a new jump list from this run can be deleted", requiresPowerShell, (t) => {
  const { execute, list, jumps } = fixture(t);
  const created = join(jumps, "new");
  const unrelated = join(jumps, "unrelated");
  const similar = join(jumps, "similar");
  writeFileSync(list, String.raw`runs\capture-33-older\profile`);
  writeFileSync(unrelated, clean);
  execute(`
    ${startFirst}
    [IO.File]::Copy($env:JUMP_LIST, (Join-Path (Split-Path $env:JUMP_LIST) 'new'))
    $similar = Join-Path (Split-Path $env:JUMP_LIST) 'similar'
    [IO.File]::WriteAllText($similar, 'runs\\capture-11-firstNext\\profile')
    Restore-ShellFile
  `);
  assert.equal(existsSync(list), true);
  assert.equal(existsSync(created), false);
  assert.equal(existsSync(similar), true);
  assert.deepEqual(readFileSync(unrelated), clean);
});

const edgeRegistry = `
  ${loadChromium()}
  function Get-EdgeMark { $script:marks }
  function Remove-ItemProperty { param($LiteralPath, $Name) $Name }
`;

test(
  "after a crash the next Edge owner preserves marks added before it started",
  requiresPowerShell,
  (t) => {
    const { execute, state } = fixture(t);
    execute(`
    ${edgeRegistry}
    $script:shellRunName = 'capture-11-first'
    $marks = @('original')
    Save-EdgeMark
  `);
    const removed = execute(`
    ${edgeRegistry}
    $script:shellRunName = 'capture-22-second'
    $marks = @('original', 'first', 'user-after-crash')
    Save-EdgeMark
    $marks += 'second'
    Restore-EdgeMark
  `);
    assert.deepEqual(removed.split(/\r?\n/), ["second"]);
    assert.equal(existsSync(`${state}.edge`), false);
  },
);

test("overlapping Edge owners leave each other's marks alone", requiresPowerShell, (t) => {
  const { execute } = fixture(t);
  const removed = execute(`
    ${edgeRegistry}
    $script:shellRunName = 'capture-11-first'
    $marks = @('original')
    Save-EdgeMark
    $marks += 'first'
    $script:shellRunName = 'capture-22-second'
    Save-EdgeMark
    $marks += 'second'
    $script:shellRunName = 'capture-11-first'
    if (Restore-EdgeMark) { throw 'Removed a mark while Edge was active' }
    $script:shellRunName = 'capture-22-second'
    Restore-EdgeMark
  `);
  assert.deepEqual(removed.split(/\r?\n/), ["first", "second"]);
});

test("Windows finds a file of WSL, and a page stays where it is", {
  skip: !(process.env.WSL_DISTRO_NAME && existsSync("/usr/bin/wslpath")) && "This is not WSL",
}, () => {
  const file = "file:///srv/a%20page%20%231.html?tab=2#top";
  assert.match(
    addressOnWindows(file),
    /^file:\/\/wsl[^/]*\/[^/]+\/srv\/a%20page%20%231\.html\?tab=2#top$/,
  );
  assert.equal(addressOnWindows("http://localhost:5173/a#b"), "http://localhost:5173/a#b");
});
