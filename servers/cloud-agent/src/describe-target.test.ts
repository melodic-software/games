import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { HELP_TEXT } from "./cli.ts";
import type { ResolvedCloudAgentConfig } from "./config.ts";
import { createCloudAgentService } from "./core.ts";
import type { GitHubPort, ListedRun } from "./port-types.ts";
import { TEST_CONFIG, TEST_REPOSITORY, TEST_RUN_ID, TEST_WORKFLOW } from "./test-support/config.ts";
import { createFactsExec } from "./test-support/facts-command.ts";
import { createFakeGitHub, TEST_RATE_LIMITS } from "./test-support/github-port.ts";
import { connectCloudAgent } from "./test-support/mcp-client.ts";

const OTHER_REPOSITORY = "acme/other-app";
const TARGET = { repository: TEST_REPOSITORY };
const CONFIG: ResolvedCloudAgentConfig = {
  ...TEST_CONFIG,
  repositories: [TEST_REPOSITORY, OTHER_REPOSITORY],
  factsCommand: ["facts"],
  maxActiveTotal: 6,
  readonlyRun: { workflow: TEST_WORKFLOW, maxActivePerRepository: 3 },
  draftPrRun: { workflow: TEST_WORKFLOW, maxActivePerRepository: 2 },
};
const RUNS: Readonly<Record<string, readonly ListedRun[]>> = {
  [TEST_REPOSITORY]: [
    { id: 1, status: "in_progress", title: "Run [mode=readonly]" },
    { id: 2, status: "queued", title: "Run [mode=draft-pr]" },
    { id: 3, status: "queued", title: "Run [mode=draft-pr]" },
    { id: 4, status: "completed", title: "Run [mode=readonly]" },
  ],
  [OTHER_REPOSITORY]: [{ id: 5, status: "in_progress", title: "Run [mode=readonly]" }],
};

function openService(
  options: { readonly config?: ResolvedCloudAgentConfig; readonly port?: Partial<GitHubPort> } = {},
) {
  const requests: string[] = [];
  const logs: string[] = [];
  const { port } = createFakeGitHub();
  const service = createCloudAgentService({
    config: options.config ?? CONFIG,
    github: {
      ...port,
      listRecentRuns: async ({ repository }) => {
        requests.push(`runs:${repository}`);
        return RUNS[repository];
      },
      getRateLimits: async () => {
        requests.push("rateLimits");
        return TEST_RATE_LIMITS;
      },
      ...options.port,
    },
    exec: createFactsExec().exec,
    log: (line) => logs.push(line),
  });
  return { service, requests, logs };
}

describe("room under the limits on active runs", () => {
  it("gives the active runs, the limit and the starts left for each configured limit", async () => {
    const { service, requests } = openService();
    const { activeRunLimits, readonlyRun, draftPrRun } = await service.describeTarget(TARGET);
    assert.deepEqual(activeRunLimits, {
      readonlyRun: { active: 1, limit: 3, startsLeft: 2 },
      draftPrRun: { active: 2, limit: 2, startsLeft: 0 },
      allRepositories: { active: 4, limit: 6, startsLeft: 2 },
    });
    assert.deepEqual([readonlyRun.allowed, draftPrRun.allowed], [true, false]);
    assert.deepEqual(
      requests.toSorted((a, b) => a.localeCompare(b)),
      ["rateLimits", `runs:${TEST_REPOSITORY}`, `runs:${OTHER_REPOSITORY}`],
    );
  });

  it("leaves out a limit that is not configured", async () => {
    const { service } = openService({
      config: { ...CONFIG, draftPrRun: undefined, maxActiveTotal: undefined },
    });
    assert.deepEqual((await service.describeTarget(TARGET)).activeRunLimits, {
      readonlyRun: { active: 1, limit: 3, startsLeft: 2 },
    });
  });

  it("never gives fewer than 0 starts left", async () => {
    const { service } = openService({ config: { ...CONFIG, maxActiveTotal: 1 } });
    assert.deepEqual((await service.describeTarget(TARGET)).activeRunLimits.allRepositories, {
      active: 4,
      limit: 1,
      startsLeft: 0,
    });
  });

  it("counts a started run that GitHub does not list yet", async () => {
    const { service } = openService({ port: { listRecentRuns: async () => [] } });
    const started = await service.startBoundedRun("draftPrRun", {
      ...TARGET,
      title: "Check the title",
      task: "Change it",
    });
    assert.equal(started.runId, TEST_RUN_ID);
    assert.deepEqual((await service.describeTarget(TARGET)).activeRunLimits, {
      readonlyRun: { active: 0, limit: 3, startsLeft: 3 },
      draftPrRun: { active: 1, limit: 2, startsLeft: 1 },
      allRepositories: { active: 1, limit: 6, startsLeft: 5 },
    });
  });

  it("counts a started run for all repositories also when GitHub does not find the workflow there", async () => {
    let isFound = true;
    const { service } = openService({
      port: { listRecentRuns: async () => (isFound ? [] : undefined) },
    });
    await service.startBoundedRun("draftPrRun", {
      ...TARGET,
      title: "Check the title",
      task: "Change it",
    });
    isFound = false;
    const { activeRunLimits } = await service.describeTarget(TARGET);
    assert.deepEqual(activeRunLimits.draftPrRun, { active: null, limit: 2, startsLeft: null });
    assert.deepEqual(activeRunLimits.allRepositories, { active: 1, limit: 6, startsLeft: 5 });
  });

  it("gives null for a count that cannot be read, and still the limit", async () => {
    const { service } = openService({
      port: { listRecentRuns: () => Promise.reject(new Error("HTTP 502")) },
    });
    assert.deepEqual((await service.describeTarget(TARGET)).activeRunLimits, {
      readonlyRun: { active: null, limit: 3, startsLeft: null },
      draftPrRun: { active: null, limit: 2, startsLeft: null },
      allRepositories: { active: null, limit: 6, startsLeft: null },
    });
  });

  it("gives null for a repository without the workflow, which has no starts to give", async () => {
    const { service } = openService({ port: { listRecentRuns: async () => undefined } });
    const { activeRunLimits, readonlyRun } = await service.describeTarget(TARGET);
    assert.equal(readonlyRun.allowed, false);
    assert.deepEqual(activeRunLimits.readonlyRun, { active: null, limit: 3, startsLeft: null });
  });
});

describe("rate limits of the login", () => {
  it("gives what GitHub reports as left for REST and GraphQL, also with no run enabled", async () => {
    const { service, requests } = openService({ config: TEST_CONFIG });
    assert.deepEqual((await service.describeTarget(TARGET)).rateLimits, TEST_RATE_LIMITS);
    assert.deepEqual(requests, ["rateLimits"]);
  });

  it("gives null when they cannot be read, and changes nothing else", async () => {
    const expected = await openService().service.describeTarget(TARGET);
    const { service, logs } = openService({
      port: { getRateLimits: () => Promise.reject(new Error("HTTP 404")) },
    });
    assert.deepEqual(await service.describeTarget(TARGET), { ...expected, rateLimits: null });
    assert.equal(logs.length, 1);
    assert.match(logs[0] ?? "", /HTTP 404/);
  });

  it("does not ask for them before a start", async () => {
    const { service, requests } = openService();
    await service.startBoundedRun("readonlyRun", {
      ...TARGET,
      title: "Check the title",
      task: "Look around",
    });
    assert.equal(requests.includes("rateLimits"), false);
  });

  it("says in the tool description and the help text that the secondary limit cannot be read", async () => {
    const { client, close } = await connectCloudAgent({
      config: TEST_CONFIG,
      github: createFakeGitHub().port,
    });
    try {
      const { tools } = await client.listTools();
      const description = tools.find(({ name }) => name === "describe_cloud_target")?.description;
      assert.match(description ?? "", /rateLimits .*secondary limit\) cannot be read/);
      assert.match(HELP_TEXT, /secondary limit on writes in a short time cannot be read/);
    } finally {
      await close();
    }
  });
});
