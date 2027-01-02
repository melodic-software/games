import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { HELP_TEXT, runCli } from "./cli.ts";
import type { ResolvedCloudAgentConfig } from "./config.ts";
import {
  STARTED_DRAFT_PR_RUN,
  STARTED_RUN,
  TEST_CONFIG,
  TEST_CONTEXT_REPOSITORY,
  TEST_REF,
  TEST_REPOSITORY,
  TEST_WORKFLOW,
} from "./test-support/config.ts";
import { createFactsExec, PUBLIC_FACTS } from "./test-support/facts-command.ts";
import { createFakeGitHub } from "./test-support/github-port.ts";
import { connectCloudAgent, parseToolJson } from "./test-support/mcp-client.ts";

const FIXED_MODE = { workflow: TEST_WORKFLOW, maxActivePerRepository: 1 };
const CONFIG: ResolvedCloudAgentConfig = {
  ...TEST_CONFIG,
  repositories: [TEST_REPOSITORY, TEST_CONTEXT_REPOSITORY],
  apiReserve: 500,
  factsCommand: ["facts"],
  readonlyRun: FIXED_MODE,
  draftPrRun: FIXED_MODE,
};

interface Scenario {
  readonly name: string;
  readonly config?: ResolvedCloudAgentConfig;
  readonly state?: Parameters<typeof createFakeGitHub>[0];
  readonly facts?: object;
  readonly tool: string;
  readonly input: Record<string, unknown>;
  readonly argv: readonly string[];
  readonly expected: readonly string[];
}

interface Answer {
  readonly code?: string;
  readonly reasons?: readonly { readonly code: string }[];
  readonly contextRepositoriesAllowed?: boolean | null;
}

const START_INPUT = { repository: TEST_REPOSITORY, title: "Check the title", task: "Look around" };
const START_ARGV = [
  "--repo",
  TEST_REPOSITORY,
  "--title",
  "Check the title",
  "--task",
  "Look around",
];

const SCENARIOS: readonly Scenario[] = [
  {
    name: "a read-only start at the run limit",
    state: { activeRuns: 1 },
    tool: "start_readonly_cloud_run",
    input: START_INPUT,
    argv: ["start-readonly", ...START_ARGV],
    expected: ["RUN_LIMIT_REACHED"],
  },
  {
    name: "a read-only start that names a context repository where they are off",
    facts: { crossRepositoryRead: false },
    tool: "start_readonly_cloud_run",
    input: { ...START_INPUT, contextRepos: [TEST_CONTEXT_REPOSITORY] },
    argv: ["start-readonly", ...START_ARGV, "--context-repo", TEST_CONTEXT_REPOSITORY],
    expected: ["CONTEXT_REPOSITORIES_OFF"],
  },
  {
    name: "a read-only start on a public repository where they are off",
    config: { ...CONFIG, publicStartsEnabled: false },
    tool: "start_readonly_cloud_run",
    input: START_INPUT,
    argv: ["start-readonly", ...START_ARGV],
    expected: ["PUBLIC_STARTS_OFF"],
  },
  {
    name: "a draft pull request start for several reasons at once",
    state: { remainingApiCalls: 1 },
    facts: { visibility: "private", usageAllowance: "exhausted" },
    tool: "start_draft_pr_cloud_run",
    input: START_INPUT,
    argv: ["start-draft-pr", ...START_ARGV],
    expected: ["API_RESERVE_REACHED", "USAGE_ALLOWANCE_EXHAUSTED"],
  },
  {
    name: "a draft pull request start where changes are not allowed",
    facts: { changesAllowed: false },
    tool: "start_draft_pr_cloud_run",
    input: START_INPUT,
    argv: ["start-draft-pr", ...START_ARGV],
    expected: ["CHANGES_NOT_ALLOWED"],
  },
  {
    name: "a dispatch without cloud budget",
    facts: { visibility: "private", usageAllowance: "exhausted" },
    tool: "dispatch_cloud_workflow",
    input: { repository: TEST_REPOSITORY, workflow: TEST_WORKFLOW },
    argv: ["dispatch", "--allow-dispatch", "--repo", TEST_REPOSITORY, "--workflow", TEST_WORKFLOW],
    expected: ["USAGE_ALLOWANCE_EXHAUSTED"],
  },
  {
    name: "a delegation that adds a trigger label without cloud budget",
    facts: { visibility: "private", usageAllowance: "exhausted" },
    tool: "delegate_cloud_issue",
    input: { repository: TEST_REPOSITORY, title: "Task", body: "", triggerLabels: ["run-agent"] },
    argv: [
      "delegate",
      "--allow-dispatch",
      "--repo",
      TEST_REPOSITORY,
      "--title",
      "Task",
      "--trigger-label",
      "run-agent",
    ],
    expected: ["USAGE_ALLOWANCE_EXHAUSTED"],
  },
];

function openScenario({ config = CONFIG, state, facts }: Scenario) {
  const github = createFakeGitHub(state);
  const { exec } = createFactsExec({ stdout: JSON.stringify({ ...PUBLIC_FACTS, ...facts }) });
  return { options: { config, github: github.port, exec }, calls: github.calls };
}

async function callOverMcp(scenario: Scenario) {
  const { options, calls } = openScenario(scenario);
  const { client, close } = await connectCloudAgent({ ...options, allowDispatch: true });
  try {
    const result = await client.callTool({ name: scenario.tool, arguments: scenario.input });
    return { failed: Boolean(result.isError), answer: parseToolJson<Answer>(result), calls };
  } finally {
    await close();
  }
}

async function callOverCli(scenario: Scenario) {
  const { options, calls } = openScenario(scenario);
  const written = { stdout: "", stderr: "" };
  const io = {
    stdout: (text: string) => {
      written.stdout += text;
    },
    stderr: (text: string) => {
      written.stderr += text;
    },
  };
  const failed = (await runCli(scenario.argv, { ...options, io })) === 1;
  return { failed, answer: JSON.parse(failed ? written.stderr : written.stdout), calls };
}

describe("refusals over MCP and the CLI", () => {
  for (const scenario of SCENARIOS) {
    it(`gives the same answer to ${scenario.name}`, async () => {
      const overMcp = await callOverMcp(scenario);
      const overCli = await callOverCli(scenario);
      assert.deepEqual(overCli, overMcp);
      assert.equal(overCli.failed, true);
      assert.equal(overCli.answer.code, "POLICY_DENIED");
      assert.deepEqual(
        overCli.answer.reasons?.map((reason) => reason.code),
        scenario.expected,
      );
      const changing = /dispatch|createIssue|linkSubIssue|addLabels|cancel|delete/;
      assert.deepEqual(
        overCli.calls.filter((call) => changing.test(call)),
        [],
      );
    });
  }

  it("keeps the raw cause of a failed read in the server log and out of both answers", async () => {
    const localDetail = "Command failed: /srv/tools/facts --key local-only";
    const argv = ["start-draft-pr", ...START_ARGV];
    const options = {
      config: CONFIG,
      github: createFakeGitHub().port,
      exec: createFactsExec({ exitCode: 3, stderr: localDetail }).exec,
    };
    const logs: string[] = [];
    const { client, close } = await connectCloudAgent({
      ...options,
      log: (line) => logs.push(line),
    });
    try {
      const result = await client.callTool({
        name: "start_draft_pr_cloud_run",
        arguments: START_INPUT,
      });
      const overMcp = JSON.stringify(parseToolJson(result));
      let overCli = "";
      const io = {
        stdout: () => {},
        stderr: (text: string) => {
          overCli += text;
        },
      };
      assert.equal(await runCli(argv, { ...options, io }), 1);
      assert.equal(overCli.trim(), overMcp);
      assert.match(overMcp, /exit code 3/);
      assert.equal(overMcp.includes(localDetail), false);
      assert.ok(logs.join("").includes(localDetail));
    } finally {
      await close();
    }
  });

  it("describes a target with the same answer", async () => {
    const scenario: Scenario = {
      name: "describe",
      state: { activeRuns: 1 },
      facts: { changesAllowed: false, crossRepositoryRead: false },
      tool: "describe_cloud_target",
      input: { repository: TEST_REPOSITORY },
      argv: ["describe", "--repo", TEST_REPOSITORY],
      expected: [],
    };
    const overMcp = await callOverMcp(scenario);
    const overCli = await callOverCli(scenario);
    assert.deepEqual(overCli, overMcp);
    assert.equal(overCli.failed, false);
    assert.equal(overCli.answer.contextRepositoriesAllowed, false);
  });
});

describe("accepted starts over MCP and the CLI", () => {
  const verifyConfig: ResolvedCloudAgentConfig = {
    ...CONFIG,
    readonlyRun: { ...FIXED_MODE, verifyMode: "verify" },
  };
  const starts = [
    { tool: "start_readonly_cloud_run", argv: ["start-readonly"], mode: "readonly" },
    {
      tool: "start_readonly_cloud_run",
      argv: ["start-readonly"],
      config: verifyConfig,
      mode: "verify",
    },
    {
      tool: "start_readonly_cloud_run",
      argv: ["start-readonly", "--branch", "feature/review-me"],
      mode: "readonly",
      branch: "feature/review-me",
    },
    {
      tool: "start_draft_pr_cloud_run",
      argv: ["start-draft-pr"],
      config: verifyConfig,
      mode: "draft-pr",
    },
    {
      tool: "start_draft_pr_cloud_run",
      argv: ["start-draft-pr", "--branch", "feature/build-on-me"],
      mode: "draft-pr",
      branch: "feature/build-on-me",
    },
  ];
  for (const { tool, argv, config, mode, branch } of starts) {
    const name = `${argv.join(" ")} in ${mode} mode`;
    it(`sends the same inputs and returns the run for ${name}`, async () => {
      const scenario: Scenario = {
        name,
        ...(config === undefined ? {} : { config }),
        tool,
        input: { ...START_INPUT, contextRepos: [TEST_CONTEXT_REPOSITORY], branch },
        argv: [...argv, ...START_ARGV, "--context-repo", TEST_CONTEXT_REPOSITORY],
        expected: [],
      };
      const overMcp = await callOverMcp(scenario);
      const overCli = await callOverCli(scenario);
      assert.deepEqual(overCli, overMcp);
      assert.equal(overCli.failed, false);
      assert.deepEqual(overCli.answer, mode === "draft-pr" ? STARTED_DRAFT_PR_RUN : STARTED_RUN);
      const branchInput = branch === undefined ? "" : `"base_branch":"${branch}",`;
      assert.equal(
        overCli.calls.at(-1),
        `gh.dispatch:${TEST_REPOSITORY}:${TEST_WORKFLOW}@${TEST_REF}:{"task_title":"Check the title","task_instructions":"${START_INPUT.task}",${branchInput}"context_repos":"${TEST_CONTEXT_REPOSITORY}","context_repo_ids":"1001","mode":"${mode}"}`,
      );
    });
  }

  it("lists --branch for both start commands in the help text, and no --run-tests", () => {
    assert.match(HELP_TEXT, /start-readonly .*\n.*\[--branch <name>\]/);
    assert.match(HELP_TEXT, /start-draft-pr .*\n.*\[--branch <name>\]/);
    assert.doesNotMatch(HELP_TEXT, /run-tests/);
  });

  it("refuses --run-tests and says that it is no longer needed", async () => {
    const github = createFakeGitHub();
    const facts = createFactsExec();
    let stderr = "";
    const exitCode = await runCli(["start-readonly", ...START_ARGV, "--run-tests"], {
      config: verifyConfig,
      github: github.port,
      exec: facts.exec,
      io: {
        stdout: () => {},
        stderr: (text) => {
          stderr += text;
        },
      },
    });
    assert.equal(exitCode, 2);
    assert.match(
      JSON.parse(stderr).error,
      /--run-tests is no longer needed.*every read-only run.*readonlyRun\.verifyMode/,
    );
    assert.deepEqual([github.calls, facts.calls], [[], []]);
  });
});
