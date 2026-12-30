import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";

import { RegistrarError } from "../descriptor.ts";
import type { EnvPort, ExecPort, FsPort } from "../ports.ts";
import {
  claudeCoversCommand,
  claudeDenySetRows,
  claudeRuleCovers,
  claudeSettingsFiles,
  createClaudeCodeAdapter,
} from "./claude-code.ts";

function createMemoryFs(initial: Record<string, string> = {}): FsPort {
  const files = new Map<string, string>(Object.entries(initial));
  return {
    async readFile(path) {
      return files.get(path);
    },
    async writeFileAtomic(path, content) {
      files.set(path, content);
    },
    async removePath(path) {
      return files.delete(path);
    },
  };
}

const noopExec: ExecPort = {
  async exec() {
    return { exitCode: 0, stdout: "", stderr: "" };
  },
};

const fakeEnv: EnvPort = { homedir: () => "/virtual/user" };

describe("claude-code inspection and hardening audit", () => {
  it("reads user, local, and project registrations from .claude.json and .mcp.json", async () => {
    const configDir = "/virtual/claude-cfg";
    const projectDir = "/virtual/project";
    const entry = (tag: string) => ({ type: "stdio", command: `/n/${tag}`, args: [] });

    const fs = createMemoryFs({
      [join(configDir, ".claude.json")]: JSON.stringify({
        mcpServers: { demo: entry("user") },
        projects: { [projectDir]: { mcpServers: { demo: entry("local") } } },
      }),
      [join(projectDir, ".mcp.json")]: JSON.stringify({ mcpServers: { demo: entry("project") } }),
    });

    const adapter = createClaudeCodeAdapter(noopExec, fs, fakeEnv);
    assert.ok(adapter.inspectRegistrations !== undefined);
    const found = await adapter.inspectRegistrations({
      name: "demo",
      projectDir,
      env: { CLAUDE_CONFIG_DIR: configDir },
    });

    assert.equal(found.configFile, join(configDir, ".claude.json"));
    assert.equal(found.byScope.user?.command, "/n/user");
    assert.equal(found.byScope.local?.command, "/n/local");
    assert.equal(found.byScope.project?.command, "/n/project");
    assert.equal(found.entries.length, 3);
  });

  for (const [name, platform, projectDir, key] of [
    ["the same path", "linux", "/virtual/project", "/virtual/project"],
    ["a slash at the end", "linux", "/virtual/project", "/virtual/project/"],
    ["other slashes and capitals on Windows", "win32", "C:\\Work\\Kite", "c:/work/kite"],
  ] as const) {
    it(`reads the local registration of the given project among several: ${name}`, async () => {
      const configDir = "/virtual/claude-cfg";
      const local = (tag: string) => ({ mcpServers: { demo: { type: "stdio", command: tag } } });
      const projects = { "/virtual/other": local("other"), [key]: local("wanted") };
      const fs = createMemoryFs({
        [join(configDir, ".claude.json")]: JSON.stringify({ projects }),
      });
      const { inspectRegistrations: inspect } = createClaudeCodeAdapter(noopExec, fs, fakeEnv);
      assert.ok(inspect !== undefined);
      const env = { CLAUDE_CONFIG_DIR: configDir };
      const found = await inspect({ name: "demo", projectDir, platform, env });
      assert.equal(found.byScope.local?.command, "wanted");
    });
  }

  it("throws INVALID_CONFIG_FILE naming the file when .claude.json or .mcp.json is corrupt JSON", async () => {
    const projectDir = "/virtual/project";
    for (const corruptFile of [
      join("/virtual/user", ".claude.json"),
      join(projectDir, ".mcp.json"),
    ]) {
      const fs = createMemoryFs({ [corruptFile]: "{" });
      const adapter = createClaudeCodeAdapter(noopExec, fs, fakeEnv);
      const inspect = adapter.inspectRegistrations;
      assert.ok(inspect !== undefined);

      await assert.rejects(
        () => inspect({ name: "demo", projectDir, env: {} }),
        (error: unknown) =>
          error instanceof RegistrarError &&
          error.code === "INVALID_CONFIG_FILE" &&
          error.message.includes(corruptFile) &&
          error.message.includes("does not parse as JSON"),
      );
    }
  });

  it("audits Edit and Bash deny-set coverage, managed settings path, and sandbox info", async () => {
    const configDir = "/virtual/claude-cfg";
    const projectDir = "/virtual/project";
    const configFile = "/virtual/etc/server.json";

    const uncoveredFs = createMemoryFs({});
    const uncoveredAdapter = createClaudeCodeAdapter(noopExec, uncoveredFs, fakeEnv);
    assert.ok(uncoveredAdapter.auditHardening !== undefined);
    const uncoveredRows = await uncoveredAdapter.auditHardening({
      paths: [{ kind: "config", path: configFile }],
      configFile,
      projectDir,
      env: { CLAUDE_CONFIG_DIR: configDir },
      platform: "linux",
    });
    assert.ok(uncoveredRows.some((row) => row.item === "deny-set config" && row.status === "WARN"));
    assert.ok(
      uncoveredRows.some((row) => row.item === "deny-set .claude.json" && row.status === "WARN"),
    );
    assert.ok(
      uncoveredRows.some((row) => row.item === "deny-set claude mcp add" && row.status === "WARN"),
    );
    assert.ok(
      uncoveredRows.some(
        (row) => row.item === "claude config" && row.detail === join(configDir, ".claude.json"),
      ),
    );

    const coveredFs = createMemoryFs({
      [join(configDir, "settings.json")]: JSON.stringify({
        permissions: { deny: ["Edit(//**)", "Bash(claude mcp add*)"] },
        sandbox: { enabled: true, allowUnsandboxedCommands: false },
      }),
    });
    const coveredAdapter = createClaudeCodeAdapter(noopExec, coveredFs, fakeEnv);
    const coveredRows = await coveredAdapter.auditHardening?.({
      paths: [{ kind: "config", path: configFile }],
      configFile,
      projectDir,
      env: { CLAUDE_CONFIG_DIR: configDir },
      platform: "linux",
    });
    assert.ok(coveredRows !== undefined);
    assert.equal(
      coveredRows.some((row) => row.status === "WARN" || row.status === "FAIL"),
      false,
    );
    assert.ok(
      coveredRows.some(
        (row) => row.item === "sandbox" && row.detail.includes("on, unsandboxed retry off"),
      ),
    );
  });

  it("trims the end of an Edit rule in linear time", () => {
    assert.equal(
      claudeRuleCovers("//virtual/dir//", "/virtual/dir/x", { platform: "linux" }),
      true,
    );

    const manySlashes = "/".repeat(20_000);
    const startedAt = performance.now();
    for (let rule = 0; rule < 40; rule += 1) {
      claudeRuleCovers(`//virtual${manySlashes}${rule}`, "/virtual/x", { platform: "linux" });
    }
    assert.ok(performance.now() - startedAt < 1_000);
  });

  it("covers exactly the paths that the wildcards of an Edit rule describe", () => {
    const cases: readonly [rule: string, path: string, isCovered: boolean][] = [
      ["//virtual/dir", "/virtual/dir", true],
      ["//virtual/dir", "/virtual/dir/a/b.json", true],
      ["//virtual/dir", "/virtual/directory", false],
      ["//virtual/dir/a", "/virtual/dir", false],
      ["//virtual/*", "/virtual/a.json", true],
      ["//virtual/*", "/virtual", false],
      ["//virtual/*.json", "/virtual/a.json", true],
      ["//virtual/*.json", "/virtual/a/b.json", false],
      ["//virtual/*.json", "/virtual/a.json/b", true],
      ["//virtual/*/b.json", "/virtual/a/b.json", true],
      ["//virtual/*/b.json", "/virtual/b.json", false],
      ["//virtual/*/b.json", "/virtual/a/a/b.json", false],
      ["//virtual/?.json", "/virtual/a.json", true],
      ["//virtual/?.json", "/virtual/.json", false],
      ["//virtual/?.json", "/virtual/ab.json", false],
      ["//virtual?a.json", "/virtual/a.json", false],
      ["//virtual/**", "/virtual/a/b.json", true],
      ["//virtual/**", "/virtual", false],
      ["//virtual**", "/virtual", true],
      ["//virtual/**/b.json", "/virtual/b.json", true],
      ["//virtual/**/b.json", "/virtual/a/a/b.json", true],
      ["//virtual/**/b.json", "/virtual/ab.json", false],
      ["//virtual/**b.json", "/virtual/a/ab.json", true],
      ["//virtual/a**/b.json", "/virtual/ab.json", true],
      ["//virtual/a**/b.json", "/virtual/a/b.json", true],
      ["//virtual/a**/b.json", "/virtual/b/b.json", false],
      ["//virtual/***", "/virtual/a/b.json", true],
      ["//**/**/b.json", "/b.json", true],
      ["//**/a/**/b.json", "/virtual/a/a/b.json", true],
      ["//**/a/**/b.json", "/virtual/b.json", false],
      ["//**", "/", true],
      ["//", "/", false],
      ["//virtual/a.json", "/virtual/a-json", false],
      ["//virtual/[ab](c)+$", "/virtual/[ab](c)+$", true],
      ["//virtual/[ab]", "/virtual/a", false],
      ["//virtual/**", "/virtual/a\nb", false],
      ["//virtual/*", "/virtual/a\nb", true],
      ["//virtual/**", "/virtual/a/a\nb", true],
      ["~/a/*", "/virtual/user/a/b.json", true],
      ["/a/*", "/project/a/b.json", true],
      ["a/*", "/project/a/b.json", false],
    ];
    for (const [rule, path, isCovered] of cases) {
      assert.equal(
        claudeRuleCovers(rule, path, {
          root: "/project",
          home: "/virtual/user",
          platform: "linux",
        }),
        isCovered,
        `${rule} and ${JSON.stringify(path)}`,
      );
    }
  });

  it("checks an Edit rule with many wildcards in time that grows with its length", () => {
    const path = "/virtual/one/two/three/four/five/six/seven/server.json";
    const startedAt = performance.now();
    for (const wildcards of ["**".repeat(7), "**/".repeat(24)]) {
      assert.equal(claudeRuleCovers(`//${wildcards}x?`, path, { platform: "linux" }), false);
      assert.equal(claudeRuleCovers(`//${wildcards}*.json`, path, { platform: "linux" }), true);
    }
    assert.ok(performance.now() - startedAt < 1_000);
  });

  it("matches Claude Code Edit/Bash permission syntax and platform managed-settings paths", () => {
    assert.equal(
      claudeRuleCovers("//virtual/dir/**", "/virtual/dir/audit/x.jsonl", { platform: "linux" }),
      true,
    );
    assert.equal(
      claudeRuleCovers("//c/ProgramData/sql/**", "C:\\ProgramData\\SQL\\config.json", {
        platform: "win32",
        home: "C:\\ProgramData\\demo-home",
      }),
      true,
    );
    assert.equal(claudeCoversCommand("Bash(claude mcp add*)", "claude mcp add-json"), true);
    assert.equal(claudeCoversCommand("Bash(claude mcp add:*)", "claude mcp add-json"), false);

    const linuxFiles = claudeSettingsFiles({
      projectDir: "/virtual/project",
      platform: "linux",
      env: {},
      home: "/virtual/user",
    });
    assert.equal(
      linuxFiles.find((file) => file.scope === "managed")?.file,
      "/etc/claude-code/managed-settings.json",
    );

    const rows = claudeDenySetRows({
      paths: [],
      scopes: [{ scope: "user", settings: {} }],
      configFile: "/virtual/etc/server.json",
      platform: "linux",
      home: "/virtual/user",
    });
    assert.equal(rows.find((row) => row.item === "edit-deny rule to keep")?.status, "INFO");
  });
});
