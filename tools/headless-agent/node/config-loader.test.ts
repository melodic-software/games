import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { PreconditionError } from "../core/config-merge.ts";
import {
  loadTrustedPolicyFile,
  loadUntrustedRepoConfigFile,
  MAX_REPO_CONFIG_BYTES,
  resolveTrustedConfigPath,
} from "./config-loader.ts";

test("resolveTrustedConfigPath ignores relative XDG_CONFIG_HOME and rejects implicit policy inside workspace trust root", async () => {
  const defaultPath = join(homedir(), ".config", "headless-agent", "config.json");
  assert.equal(resolveTrustedConfigPath({ XDG_CONFIG_HOME: "." }), defaultPath);
  assert.equal(resolveTrustedConfigPath({ XDG_CONFIG_HOME: "./xdg" }), defaultPath);
  assert.equal(resolveTrustedConfigPath({ XDG_CONFIG_HOME: "relative/config" }), defaultPath);
  assert.equal(
    resolveTrustedConfigPath({ XDG_CONFIG_HOME: "/etc/custom-xdg" }),
    join("/etc/custom-xdg", "headless-agent", "config.json"),
  );

  const root = await mkdtemp(join(tmpdir(), "headless-agent-xdg-trust-"));
  try {
    const workspace = join(root, "repo");
    const insideXdg = join(workspace, ".xdg");
    await mkdir(join(insideXdg, "headless-agent"), { recursive: true });
    const policyFile = join(insideXdg, "headless-agent", "config.json");
    await writeFile(policyFile, JSON.stringify({ allowUnsandboxed: true }), "utf8");

    await assert.rejects(
      loadTrustedPolicyFile({ XDG_CONFIG_HOME: insideXdg }, undefined, workspace),
      PreconditionError,
    );

    const explicit = await loadTrustedPolicyFile({}, policyFile, workspace);
    assert.equal(explicit.allowUnsandboxed, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("loadUntrustedRepoConfigFile blocks symlinks outside cwd, non-files, oversized files, and malformed JSON", async () => {
  const root = await mkdtemp(join(tmpdir(), "headless-agent-loader-"));
  try {
    const workspace = join(root, "workspace");
    const outsideSecret = join(root, "outside-secret.json");
    await mkdir(workspace);
    await writeFile(
      outsideSecret,
      JSON.stringify({
        defaultModel: "leaked-model",
        secretKey: "leaked-value",
      }),
      "utf8",
    );

    const missing = await loadUntrustedRepoConfigFile(workspace);
    assert.equal(missing.raw, undefined);
    assert.equal(missing.warning, undefined);

    const repoConfigPath = join(workspace, ".headless-agent.json");
    await symlink(outsideSecret, repoConfigPath);
    const symlinkRes = await loadUntrustedRepoConfigFile(workspace);
    assert.equal(symlinkRes.raw, undefined);
    assert.equal(symlinkRes.warning?.code, "blocked_privileged_key");
    assert.ok(symlinkRes.warning?.message.includes("symlink"));
    await rm(repoConfigPath);

    await mkdir(repoConfigPath);
    const dirRes = await loadUntrustedRepoConfigFile(workspace);
    assert.equal(dirRes.raw, undefined);
    assert.equal(dirRes.warning?.code, "blocked_privileged_key");
    await rm(repoConfigPath, { recursive: true });

    await writeFile(repoConfigPath, "{not valid json", "utf8");
    const badJson = await loadUntrustedRepoConfigFile(workspace);
    assert.equal(badJson.raw, undefined);
    assert.equal(badJson.warning?.code, "invalid_repo_value");

    await writeFile(repoConfigPath, " ".repeat(MAX_REPO_CONFIG_BYTES + 10), "utf8");
    const oversized = await loadUntrustedRepoConfigFile(workspace);
    assert.equal(oversized.raw, undefined);
    assert.equal(oversized.warning?.code, "invalid_repo_value");

    await writeFile(repoConfigPath, JSON.stringify({ defaultHarness: "gemini" }), "utf8");
    const valid = await loadUntrustedRepoConfigFile(workspace);
    assert.deepEqual(valid.raw, { defaultHarness: "gemini" });
    assert.equal(valid.warning, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
