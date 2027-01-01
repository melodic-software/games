import assert from "node:assert/strict";
import { execFile as execFileCb } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { promisify } from "node:util";

import type { TargetConfig } from "./core/config-types.ts";
import {
  deriveRepoSlugFromRemoteUrl,
  extractOriginSlugFromGitConfigList,
  extractOriginSlugFromSanitizedConfig,
  isValidRepoSlug,
  parseRepoSlugOrUrl,
} from "./core/repo-slug.ts";
import { type ExecPort, nodeExecPort } from "./node/exec.ts";
import { buildPosixOriginUrlAwk } from "./node/git-scripts-posix.ts";
import { buildWindowsOriginUrlPsHelper } from "./node/git-scripts-windows-helpers.ts";
import { probeGitWorkspaces } from "./node/probe-workspaces.ts";

const execFileAsync = promisify(execFileCb);

const SAMPLE_USER = "sample-user";
const SAMPLE_MARKER = ["redacted", "userinfo", "marker"].join("-");

function syntheticUserinfoUrl(scheme: string, hostAndPath: string): string {
  return [scheme, "://", [SAMPLE_USER, SAMPLE_MARKER].join(":"), "@", hostAndPath].join("");
}

const PWSH_START_TIMEOUT_MS = 60_000;

async function runPosixAwk(script: string, inputs: readonly string[]): Promise<string[]> {
  const { stdout } = await execFileAsync(
    "sh",
    [
      "-c",
      'for input do printf "%s" "$input" | LC_ALL=C awk -F "\t" "$AWK_SCRIPT" || exit; printf "\\0"; done',
      "_",
      ...inputs,
    ],
    { env: { ...process.env, AWK_SCRIPT: script }, timeout: 5000 },
  );
  return stdout.split("\0").slice(0, -1);
}

async function runPwshIfAvailable(
  command: string,
  env: Readonly<Record<string, string>> = {},
): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync(
      "pwsh",
      ["-NoProfile", "-NonInteractive", "-Command", command],
      { env: { ...process.env, ...env }, timeout: PWSH_START_TIMEOUT_MS },
    );
    return stdout.trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

describe("repo-slug parsing and sanitization", () => {
  it("parses SSH, ssh://, https://, custom hosts, and strips userinfo without leaking it", () => {
    const httpsWithUserinfo = syntheticUserinfoUrl("https", "example.test/acme/widget.git");
    const httpSubgroupWithUserinfo = syntheticUserinfoUrl(
      "http",
      "git.example.test:8443/org/sub/widget.git?ref=main",
    );
    const cases: readonly [string, string | undefined][] = [
      ["git@github.com:acme/widget.git", "acme/widget"],
      ["git@git.example.test:acme/widget", "acme/widget"],
      ["git@git.example.test:/acme/widget.git/", "acme/widget"],
      ["ssh://git@git.example.test:2222/acme/widget.git", "acme/widget"],
      ["https://github.com/acme/.github.git", "acme/.github"],
      [httpsWithUserinfo, "acme/widget"],
      [httpSubgroupWithUserinfo, "sub/widget"],
      ["git://git.example.test/acme/widget.git", "acme/widget"],
      ["/srv/repos/acme/widget", undefined],
      ["./acme/widget", undefined],
      ["../acme/widget", undefined],
      ["file:///srv/repos/acme/widget.git", undefined],
      ["X:\\ws\\acme\\widget", undefined],
      ["https://github.com/only-one", undefined],
      ["https://github.com/-bad/widget.git", undefined],
      ["https://github.com/acme/-bad.git", undefined],
      ["https://github.com/acme/../widget.git", undefined],
      ["https://github.com/acme/wid get.git", undefined],
      ["https://github.com/acme/widget\n", undefined],
    ];

    for (const [raw, expected] of cases) {
      const actual = deriveRepoSlugFromRemoteUrl(raw);
      assert.equal(actual, expected, `unexpected slug for ${JSON.stringify(raw)}`);
      if (actual !== undefined) {
        assert.equal(actual.includes(SAMPLE_MARKER), false);
        assert.equal(actual.includes(SAMPLE_USER), false);
      }
    }

    assert.equal(isValidRepoSlug("acme/widget"), true);
    assert.equal(isValidRepoSlug("acme/.github"), true);
    assert.equal(isValidRepoSlug("-acme/widget"), false);
    assert.equal(isValidRepoSlug("acme/-widget"), false);
    assert.equal(isValidRepoSlug("widget"), false);
    assert.equal(isValidRepoSlug("github.com/acme/widget"), false);
    assert.equal(isValidRepoSlug("acme/.."), false);
  });

  it("prefers first origin URL within a scope while letting worktree override local", () => {
    const primaryLocalUrl = syntheticUserinfoUrl("https", "example.test/acme/primary.git");
    const multiLocalCfg = [
      "global\tremote.origin.url=https://example.test/global/ignored.git",
      `local\tremote.origin.url=${primaryLocalUrl}`,
      "local\tremote.origin.url=https://example.test/acme/mirror.git",
    ].join("\n");
    assert.equal(extractOriginSlugFromGitConfigList(multiLocalCfg), "acme/primary");

    const worktreeOverrideCfg = [
      multiLocalCfg,
      "worktree\tremote.origin.url=git@git.example.test:acme/wt-primary.git",
      "worktree\tremote.origin.url=git@git.example.test:acme/wt-mirror.git",
    ].join("\n");
    assert.equal(extractOriginSlugFromGitConfigList(worktreeOverrideCfg), "acme/wt-primary");

    const globalOnly = "global\tremote.origin.url=https://example.test/global/ignored.git\n";
    assert.equal(extractOriginSlugFromGitConfigList(globalOnly), undefined);

    const mainIni = [
      '[remote "upstream"]',
      "\turl = https://example.test/other/upstream.git",
      '[remote "origin"]',
      `\turl = "${primaryLocalUrl}"`,
      "\turl = https://example.test/acme/mirror.git",
    ].join("\n");
    const wtIni = [
      '[remote "origin"]',
      "\turl = ssh://git@git.example.test/acme/wt-primary.git",
      "\turl = ssh://git@git.example.test/acme/wt-mirror.git",
    ].join("\n");
    assert.equal(extractOriginSlugFromSanitizedConfig(mainIni), "acme/primary");
    assert.equal(extractOriginSlugFromSanitizedConfig(mainIni, wtIni), "acme/wt-primary");
  });

  it("maintains strict parity across TypeScript, POSIX awk, and PowerShell without emitting userinfo on the wire", async () => {
    const authUrl = syntheticUserinfoUrl("https", "example.test/acme/widget.git");
    const scpWithUserPass = `${SAMPLE_USER}:${SAMPLE_MARKER}@github.com:acme/demo.git`;
    const scpWithQuery = `git@github.com:acme/demo.git?token=${SAMPLE_MARKER}`;
    const scpWithFragment = `git@github.com:acme/demo.git#${SAMPLE_MARKER}`;
    const queryAtSpoof = `https://github.com?x=${SAMPLE_MARKER}@evil.test/acme/demo.git`;
    const vectors: readonly [string, string][] = [
      [authUrl, "acme/widget"],
      ["git@git.example.test:acme/widget.git", "acme/widget"],
      ["ssh://git@git.example.test:2222/org/sub/widget.git", "sub/widget"],
      ["file:///srv/repos/acme/widget.git", ""],
      ["/srv/repos/acme/widget", ""],
      ["X:\\workspace\\acme\\widget", ""],
      ["https://example.test/acme\\widget.git", ""],
      [scpWithUserPass, ""],
      [scpWithQuery, ""],
      [scpWithFragment, ""],
      [queryAtSpoof, ""],
      ["https://example.test/-bad/widget.git", ""],
      ["https://example.test/acme/widget.git//", "acme/widget"],
      ["https://example.test/acme/widget//.git", "acme/widget"],
      ["https://example.test/acme//widget", ""],
      ['"https://example.test/acme/widget  "  ', "acme/widget"],
    ];

    const mirrorUrl = "https://example.test/acme/mirror.git";
    const cfgExamples = [
      ...vectors.map(([rawUrl]) => [
        `local\tremote.origin.url=${rawUrl}`,
        `local\tremote.origin.url=${mirrorUrl}`,
      ]),
      [
        "local\tremote.origin.url=https://example.test/acme/local-primary.git",
        "worktree\tremote.origin.url=https://example.test/acme/wt-primary.git",
        "worktree\tremote.origin.url=https://example.test/acme/wt-mirror.git",
      ],
    ];
    const cfgWires = await runPosixAwk(
      buildPosixOriginUrlAwk("list"),
      cfgExamples.map((lines) => `${lines.join("\n")}\n`),
    );
    const iniWires = await runPosixAwk(
      buildPosixOriginUrlAwk("ini"),
      vectors.map(([rawUrl]) => `[remote "origin"]\n\turl = ${rawUrl}\n\turl = ${mirrorUrl}\n`),
    );
    assert.equal(cfgWires.length, cfgExamples.length);
    assert.equal(iniWires.length, vectors.length);
    for (const [index, [rawUrl, expected]] of vectors.entries()) {
      assert.equal(
        deriveRepoSlugFromRemoteUrl(rawUrl) ?? "",
        expected,
        `TS mismatch for ${rawUrl}`,
      );
      const cfgWire = cfgWires[index] ?? "";
      const iniWire = iniWires[index] ?? "";
      assert.equal(cfgWire.includes(SAMPLE_MARKER), false, `POSIX cfg leaked marker for ${rawUrl}`);
      assert.equal(iniWire.includes(SAMPLE_MARKER), false, `POSIX ini leaked marker for ${rawUrl}`);
      assert.equal(cfgWire.includes("\\"), false, `POSIX cfg leaked backslash for ${rawUrl}`);
      assert.equal(iniWire.includes("\\"), false, `POSIX ini leaked backslash for ${rawUrl}`);
      assert.equal(parseRepoSlugOrUrl(cfgWire) ?? "", expected, `POSIX cfg mismatch for ${rawUrl}`);
      assert.equal(parseRepoSlugOrUrl(iniWire) ?? "", expected, `POSIX ini mismatch for ${rawUrl}`);
    }
    assert.equal(parseRepoSlugOrUrl(cfgWires.at(-1)), "acme/wt-primary");

    const psOut = await runPwshIfAvailable(
      `${buildWindowsOriginUrlPsHelper("list")}\n$env:CFG_EXAMPLES | ConvertFrom-Json | ForEach-Object { ConvertTo-Json -Compress -InputObject (Get-OriginUrlFromCfgLines $_) }`,
      { CFG_EXAMPLES: JSON.stringify(cfgExamples) },
    );
    if (psOut !== undefined) {
      const psWires = psOut.split(/\r?\n/).map((line): unknown => JSON.parse(line));
      for (const [index, [rawUrl, expected]] of vectors.entries()) {
        const wire = psWires[index];
        assert.ok(typeof wire === "string", `PS returned no single URL for ${rawUrl}`);
        assert.equal(wire.includes(SAMPLE_MARKER), false, `PS leaked marker for ${rawUrl}`);
        assert.equal(wire.includes("\\"), false, `PS leaked backslash for ${rawUrl}`);
        assert.equal(parseRepoSlugOrUrl(wire) ?? "", expected, `PS mismatch for ${rawUrl}`);
      }
      assert.equal(psOut.includes(SAMPLE_MARKER), false);
      assert.equal(psWires.length, cfgExamples.length);
      assert.equal(parseRepoSlugOrUrl(String(psWires.at(-1))), "acme/wt-primary");
    }
  });

  it("reads a remote URL with long runs of slashes or blanks in linear time", async () => {
    const startedAt = performance.now();
    assert.equal(
      deriveRepoSlugFromRemoteUrl(`https://example.test/acme${"/".repeat(100_000)}widget`),
      undefined,
    );
    const urls = ["/", " "].map((run) => `https://example.test/acme${run.repeat(40_000)}widget`);
    const listed = await runPosixAwk(
      buildPosixOriginUrlAwk("list"),
      urls.map((url) => `local\tremote.origin.url=${url}\n`),
    );
    const written = await runPosixAwk(
      buildPosixOriginUrlAwk("ini"),
      urls.map((url) => `[remote "origin"]\n\turl = ${url}\n`),
    );
    for (const wires of [listed, written]) {
      assert.deepEqual(
        wires.map((wire) => parseRepoSlugOrUrl(wire)),
        [undefined, undefined],
      );
    }
    assert.ok(performance.now() - startedAt < 1_000);
  });

  it("populates origin repoSlug for flat worktrees across local, POSIX SSH, and cross-user probes without leaking userinfo", async () => {
    const tmp = await mkdtemp(join(os.tmpdir(), "host-inspect-origin-slug-"));
    const mainRepo = join(tmp, "repos", "demo-app");
    const flatWorktree = join(tmp, "worktrees", "demo-app-ci-win");
    const primaryAuthUrl = syntheticUserinfoUrl("https", "example.test/acme/demo-app.git");

    try {
      await execFileAsync("git", ["init", "-b", "main", mainRepo], { timeout: 5000 });
      await execFileAsync("git", ["-C", mainRepo, "config", "user.email", "test@example.com"]);
      await execFileAsync("git", ["-C", mainRepo, "config", "user.name", "Test"]);
      await execFileAsync("git", ["-C", mainRepo, "remote", "add", "origin", primaryAuthUrl]);
      await execFileAsync("git", [
        "-C",
        mainRepo,
        "config",
        "--add",
        "remote.origin.url",
        "https://example.test/acme/mirror-ignored.git",
      ]);
      await execFileAsync("git", [
        "-C",
        mainRepo,
        "-c",
        "commit.gpgsign=false",
        "commit",
        "--allow-empty",
        "-m",
        "init",
      ]);
      await execFileAsync("git", [
        "-C",
        mainRepo,
        "worktree",
        "add",
        "-b",
        "feat/ci-win",
        flatWorktree,
      ]);

      const localTarget: TargetConfig = {
        name: "local-box",
        transport: "local",
        sshCommand: "ssh",
        os: "linux",
        reposRoot: join(tmp, "repos"),
        worktreeRoots: [join(tmp, "worktrees")],
        timeoutMs: 10000,
      };
      const localRes = await probeGitWorkspaces(localTarget, { includeClean: true });
      assert.equal(localRes.online, true);
      assert.equal(localRes.workspaces.length, 2);
      for (const ws of localRes.workspaces) {
        assert.equal(ws.repoSlug, "acme/demo-app");
      }
      assert.equal(JSON.stringify(localRes).includes(SAMPLE_MARKER), false);

      const localCrossUserRes = await probeGitWorkspaces(
        { ...localTarget, allowCrossUserGitRepos: true },
        { includeClean: true },
      );
      assert.equal(localCrossUserRes.online, true);
      for (const ws of localCrossUserRes.workspaces) {
        assert.equal(ws.repoSlug, "acme/demo-app");
      }
      assert.equal(JSON.stringify(localCrossUserRes).includes(SAMPLE_MARKER), false);

      let capturedWireStdout = "";
      const sshAsLocalExec: ExecPort = {
        async execFile(_file, args, options) {
          const remoteCmd = args.at(-1) ?? "";
          const res = await nodeExecPort.execFile("sh", ["-c", remoteCmd], options);
          capturedWireStdout += res.stdout;
          return res;
        },
      };
      for (const allowCrossUser of [false, true]) {
        capturedWireStdout = "";
        const remoteRes = await probeGitWorkspaces(
          {
            ...localTarget,
            transport: "ssh",
            sshHost: "fake-box",
            allowCrossUserGitRepos: allowCrossUser,
          },
          { exec: sshAsLocalExec, includeClean: true },
        );
        assert.equal(remoteRes.online, true);
        assert.equal(remoteRes.workspaces.length, 2);
        for (const ws of remoteRes.workspaces) {
          assert.equal(ws.repoSlug, "acme/demo-app");
        }
        assert.equal(capturedWireStdout.includes(SAMPLE_MARKER), false);
      }
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("preserves origin repoSlug on filter-skipped flat worktrees without running git status across local, POSIX, and Windows paths", async () => {
    const tmp = await mkdtemp(join(os.tmpdir(), "host-inspect-filter-slug-"));
    const mainRepo = join(tmp, "repos", "sample-docs");
    const flatWorktree = join(tmp, "worktrees", "sample-docs-ci-win");
    const authUrl = syntheticUserinfoUrl("https", "example.test/acme/sample-docs.git");

    try {
      await execFileAsync("git", ["init", "-b", "main", mainRepo], { timeout: 5000 });
      await execFileAsync("git", ["-C", mainRepo, "config", "user.email", "test@example.com"]);
      await execFileAsync("git", ["-C", mainRepo, "config", "user.name", "Test"]);
      await execFileAsync("git", ["-C", mainRepo, "remote", "add", "origin", authUrl]);
      await execFileAsync("git", [
        "-C",
        mainRepo,
        "config",
        "filter.lfs.clean",
        "git-lfs clean -- %f",
      ]);
      await execFileAsync("git", [
        "-C",
        mainRepo,
        "-c",
        "commit.gpgsign=false",
        "commit",
        "--allow-empty",
        "-m",
        "init",
      ]);
      await execFileAsync("git", [
        "-C",
        mainRepo,
        "worktree",
        "add",
        "-b",
        "feat/ci-win",
        flatWorktree,
      ]);

      const invokedGitArgs: string[][] = [];
      const trackingLocalExec: ExecPort = {
        async execFile(file, args, options) {
          if (file === "git") {
            invokedGitArgs.push([...args]);
          }
          return await nodeExecPort.execFile(file, args, options);
        },
      };
      const localTarget: TargetConfig = {
        name: "local-box",
        transport: "local",
        sshCommand: "ssh",
        os: "linux",
        reposRoot: join(tmp, "repos"),
        worktreeRoots: [join(tmp, "worktrees")],
        timeoutMs: 10000,
      };

      const localRes = await probeGitWorkspaces(localTarget, {
        exec: trackingLocalExec,
        includeClean: true,
      });
      assert.equal(localRes.online, true);
      assert.equal(localRes.workspaces.length, 2);
      assert.equal(
        invokedGitArgs.some((args) => args.includes("status")),
        false,
        "git status must never run on filter-skipped repositories",
      );
      for (const ws of localRes.workspaces) {
        assert.equal(ws.branch, "(skipped)");
        assert.ok(ws.skippedReason?.includes("filter.*"));
        assert.equal(ws.repoSlug, "acme/sample-docs");
      }
      assert.equal(JSON.stringify(localRes).includes(SAMPLE_MARKER), false);

      let posixWireStdout = "";
      const sshAsLocalExec: ExecPort = {
        async execFile(_file, args, options) {
          const remoteCmd = args.at(-1) ?? "";
          const res = await nodeExecPort.execFile("sh", ["-c", remoteCmd], options);
          posixWireStdout += res.stdout;
          return res;
        },
      };
      const posixRes = await probeGitWorkspaces(
        { ...localTarget, transport: "ssh", sshHost: "fake-box" },
        { exec: sshAsLocalExec, includeClean: true },
      );
      assert.equal(posixRes.online, true);
      assert.equal(posixRes.workspaces.length, 2);
      for (const ws of posixRes.workspaces) {
        assert.equal(ws.branch, "(skipped)");
        assert.ok(ws.skippedReason?.includes("filter.*"));
        assert.equal(ws.repoSlug, "acme/sample-docs");
      }
      assert.equal(posixWireStdout.includes(SAMPLE_MARKER), false);

      const pwshTarget: TargetConfig = {
        ...localTarget,
        transport: "wsl-interop",
        os: "windows",
        powershellCommand: "pwsh",
      };
      const pwshCheck = await runPwshIfAvailable("Write-Output 'ok'");
      if (pwshCheck === "ok") {
        let winWireStdout = "";
        const trackingPwshExec: ExecPort = {
          async execFile(file, args, options) {
            const res = await nodeExecPort.execFile(file, args, options);
            winWireStdout += res.stdout;
            return res;
          },
        };
        const winRes = await probeGitWorkspaces(pwshTarget, {
          exec: trackingPwshExec,
          includeClean: true,
        });
        assert.equal(winRes.online, true);
        assert.equal(winRes.workspaces.length, 2);
        for (const ws of winRes.workspaces) {
          assert.equal(ws.branch, "(skipped)");
          assert.ok(ws.skippedReason?.includes("filter.*"));
          assert.equal(ws.repoSlug, "acme/sample-docs");
        }
        assert.equal(winWireStdout.includes(SAMPLE_MARKER), false);
      }
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
