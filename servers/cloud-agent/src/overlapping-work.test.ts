import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ExecPort } from "@melodic-software/github-cli";

import { HELP_TEXT, runCli } from "./cli.ts";
import type { ResolvedCloudAgentConfig } from "./config.ts";
import type { StartCloudRunResult } from "./core.ts";
import {
  STARTED_DRAFT_PR_RUN,
  STARTED_RUN,
  TEST_CONFIG,
  TEST_REPOSITORY,
  TEST_RUN_ID,
  TEST_WORKFLOW,
} from "./test-support/config.ts";
import { PUBLIC_FACTS } from "./test-support/facts-command.ts";
import { connectCloudAgent, parseToolJson } from "./test-support/mcp-client.ts";

type ExecResult = Awaited<ReturnType<ExecPort["execFile"]>>;

interface PullRequestState {
  readonly number: number;
  readonly title?: string;
  readonly isDraft?: boolean;
  readonly files: readonly string[] | null;
  readonly hasMoreFiles?: boolean;
}

interface GitHubState {
  readonly pullRequests?: readonly PullRequestState[];
  readonly total?: number;
  readonly lookup?: Partial<ExecResult>;
  readonly activeRuns?: readonly string[];
  readonly dispatch?: Partial<ExecResult>;
}

const CONFIG: ResolvedCloudAgentConfig = {
  ...TEST_CONFIG,
  factsCommand: ["facts"],
  readonlyRun: { workflow: TEST_WORKFLOW, maxActivePerRepository: 5 },
  draftPrRun: { workflow: TEST_WORKFLOW, maxActivePerRepository: 5 },
};

const answer = (value: unknown): ExecResult => ({
  stdout: JSON.stringify(value),
  stderr: "",
  exitCode: 0,
});

function answerLookup({ pullRequests = [], total, lookup }: GitHubState): ExecResult {
  const nodes = pullRequests.map(({ number, title, isDraft, files, hasMoreFiles }) => ({
    number,
    title: title ?? `Change ${number}`,
    isDraft: isDraft ?? false,
    files: files && {
      pageInfo: { hasNextPage: hasMoreFiles ?? false },
      nodes: files.map((path) => ({ path })),
    },
  }));
  const open = { totalCount: total ?? nodes.length, nodes };
  return {
    ...answer({ data: { rateLimit: { cost: 1 }, repository: { pullRequests: open } } }),
    ...lookup,
  };
}

function openStandIn(state: GitHubState) {
  const lookups: (readonly string[])[] = [];
  const dispatches: (readonly string[])[] = [];
  const exec: ExecPort = {
    async execFile(command, args) {
      if (command === "facts") {
        return answer(PUBLIC_FACTS);
      }
      if (args.includes("graphql")) {
        lookups.push(args);
        return answerLookup(state);
      }
      if (args.some((arg) => arg.endsWith("/dispatches"))) {
        dispatches.push(args);
        return { ...answer({ workflow_run_id: TEST_RUN_ID }), ...state.dispatch };
      }
      const runs = (state.activeRuns ?? []).map((mode, id) => ({
        id,
        status: "in_progress",
        display_title: `Run [mode=${mode}]`,
      }));
      return answer({ workflow_runs: runs });
    },
  };
  return { exec, lookups, dispatches };
}

async function startOverMcp(
  task: string,
  state: GitHubState = {},
  name = "start_draft_pr_cloud_run",
) {
  const { exec, ...requests } = openStandIn(state);
  const { client, close } = await connectCloudAgent({ config: CONFIG, exec, log: () => {} });
  try {
    const result = await client.callTool({
      name,
      arguments: { repository: TEST_REPOSITORY, title: "Check the title", task },
    });
    return { failed: Boolean(result.isError), started: parseToolJson(result), ...requests };
  } finally {
    await close();
  }
}

async function startOverCli(task: string, state: GitHubState = {}) {
  const { exec, ...requests } = openStandIn(state);
  let stdout = "";
  const io = {
    stdout: (text: string) => {
      stdout += text;
    },
    stderr: () => {},
  };
  const argv = [
    "start-draft-pr",
    "--repo",
    TEST_REPOSITORY,
    "--title",
    "Check the title",
    "--task",
    task,
  ];
  assert.equal(await runCli(argv, { config: CONFIG, exec, io }), 0);
  return { started: JSON.parse(stdout), ...requests };
}

async function readOverlap(task: string, state: GitHubState) {
  const { started, dispatches } = await startOverMcp(task, state);
  assert.equal(started.runId, TEST_RUN_ID);
  assert.equal(dispatches.length, 1);
  const { overlappingWork } = started as unknown as StartCloudRunResult;
  assert.ok(overlappingWork);
  return overlappingWork;
}

async function findShared(task: string, files: readonly string[]) {
  const overlap = await readOverlap(task, { pullRequests: [{ number: 1, files }] });
  return overlap.lookup === "done" ? (overlap.pullRequests[0]?.sharedPaths ?? []) : overlap.lookup;
}

describe("open pull requests that change what the task names", () => {
  it("names each match with one request, over MCP and the CLI", async () => {
    const task = "Fix `src/a.ts` and README.md.";
    const state: GitHubState = {
      pullRequests: [
        { number: 7, title: "Rework a", isDraft: true, files: ["src/a.ts", "src/b.ts"] },
        { number: 8, title: "Other", files: ["src/c.ts"] },
        { number: 9, title: "Docs", files: ["docs/README.md", "src/a.ts"] },
      ],
      activeRuns: ["draft-pr", "readonly", "draft-pr"],
    };
    const overMcp = await startOverMcp(task, state);
    const overCli = await startOverCli(task, state);
    for (const { started, lookups } of [overMcp, overCli]) {
      assert.deepEqual(started, {
        ...STARTED_RUN,
        otherActiveDraftPrRuns: 2,
        overlappingWork: {
          lookup: "done",
          pullRequests: [
            { number: 7, title: "Rework a", isDraft: true, sharedPaths: ["src/a.ts"] },
            {
              number: 9,
              title: "Docs",
              isDraft: false,
              sharedPaths: ["docs/README.md", "src/a.ts"],
            },
          ],
          comparedPaths: ["src/a.ts", "README.md"],
          comparedPullRequests: 3,
          limitsReached: [],
          graphqlPoints: 1,
        },
      });
      assert.equal(lookups.length, 1);
      assert.match(
        lookups[0]?.join(" ") ?? "",
        /pullRequests\(states:OPEN,first:100,.* files\(first:100\)/,
      );
    }
  });

  it("gives an empty list when none matches", async () => {
    assert.deepEqual(
      await readOverlap("Fix src/a.ts", {
        pullRequests: [{ number: 7, files: ["src/a.tsx", "lib/src/a.ts"] }],
      }),
      {
        lookup: "done",
        pullRequests: [],
        comparedPaths: ["src/a.ts"],
        comparedPullRequests: 1,
        limitsReached: [],
        graphqlPoints: 1,
      },
    );
  });

  it("matches every file in a folder", async () => {
    const files = [".github/workflows/ci.yml", ".github/workflows/a/b.yml", ".github/other.yml"];
    const inFolder = files.slice(0, 2);
    for (const folder of [
      ".github/workflows/",
      ".github/workflows",
      "./.github/workflows/",
      ".github/workflows/**",
    ]) {
      assert.deepEqual(await findShared(`Change ${folder}.`, files), inFolder, folder);
    }
  });

  it("finds a path in the marks that surround it", async () => {
    for (const text of [
      "(src/a.ts)",
      "**src/a.ts**",
      "[the file](src/a.ts)",
      "src/a.ts:42",
      "src/a.ts#L42",
      "src/b.ts,src/a.ts;",
      "Is it “src/a.ts”?",
      "a.ts",
    ]) {
      assert.deepEqual(await findShared(text, ["src/a.ts"]), ["src/a.ts"], text);
    }
  });

  it("keeps the brackets that belong to a path", async () => {
    const files = ["src/app/[id]/page.tsx", "src/(auth)/[slug].tsx", "(auth)/page.tsx"];
    for (const [text, shared] of [
      ["Fix src/app/[id]/.", files.slice(0, 1)],
      ["Fix (src/app/[id])", files.slice(0, 1)],
      ["Fix (see [slug].tsx)", files.slice(1, 2)],
      ["Fix (src/(auth)/[slug].tsx).", files.slice(1, 2)],
      ["Fix **(auth)/page.tsx**", files.slice(2)],
    ] as const) {
      assert.deepEqual(await findShared(text, files), shared, text);
    }
  });

  it("does not take other text for a path", async () => {
    const files = ["src/a.ts", "a.ts", "docs/1.2.3/and.md", "or", "and", "Makefile", "24.5"];
    for (const text of [
      "See https://github.com/acme/demo-app/blob/main/src/a.ts",
      "See https://example.com/a.ts.",
      "See github.com/acme/demo-app/blob/main/src/a.ts",
      "Use version 1.2.3, v1.2.3 or 24.5",
      "Use node/24.5",
      "this and/or that",
      "the folder src",
      "the Makefile",
      "src/*.ts",
      "data.ts",
      "./ and / and ..",
    ]) {
      const shared = await findShared(text, files);
      assert.ok(shared === "skipped" || shared.length === 0, `${text}: ${shared}`);
    }
  });

  it("sends no request when the task names no path", async () => {
    const { started, lookups } = await startOverMcp("Use version 1.2.3, see https://a.dev/b.ts");
    assert.deepEqual(started, STARTED_DRAFT_PR_RUN);
    assert.deepEqual(lookups, []);
  });
});

describe("limits of the lookup", () => {
  it("says how many pull requests were left out", async () => {
    const overlap = await readOverlap("Fix src/a.ts", {
      total: 130,
      pullRequests: Array.from({ length: 100 }, (_, number) => ({ number, files: [] })),
    });
    assert.equal(overlap.lookup, "done");
    assert.ok("limitsReached" in overlap);
    assert.equal(overlap.comparedPullRequests, 100);
    assert.deepEqual(overlap.limitsReached, [
      "Compared only 100 of 130 open pull requests, the last updated ones. The limit is 100.",
    ]);
  });

  it("names the pull requests whose files were not all compared, and still their matches", async () => {
    const overlap = await readOverlap("Fix src/a.ts", {
      pullRequests: [
        { number: 7, files: ["src/a.ts"], hasMoreFiles: true },
        { number: 8, files: null },
        { number: 9, files: ["src/b.ts"] },
      ],
    });
    assert.ok("limitsReached" in overlap);
    assert.deepEqual(
      overlap.pullRequests.map(({ number }) => number),
      [7],
    );
    assert.deepEqual(overlap.limitsReached, [
      "Compared only some files of #7, #8. The limit is 100 files for each pull request.",
    ]);
  });

  it("lists at most 20 shared paths of one pull request", async () => {
    const files = Array.from({ length: 21 }, (_, index) => `src/${index}.ts`);
    const overlap = await readOverlap("Change src/", { pullRequests: [{ number: 7, files }] });
    assert.ok("limitsReached" in overlap);
    assert.deepEqual(overlap.pullRequests[0]?.sharedPaths, files.slice(0, 20));
    assert.deepEqual(overlap.limitsReached, ["Listed only the first 20 shared paths of #7."]);
  });
});

describe("a lookup beside the start", () => {
  const failures: readonly {
    readonly name: string;
    readonly lookup: Partial<ExecResult>;
    readonly reason: RegExp;
  }[] = [
    {
      name: "GitHub refuses it",
      lookup: { exitCode: 1, stderr: "gh: API rate limit exceeded" },
      reason: /rate limit exceeded/,
    },
    {
      name: "no answer comes in time",
      lookup: { exitCode: 1, stderr: "Command failed: gh api graphql", timedOut: true },
      reason: /no answer within 30000 ms/,
    },
    { name: "the answer is not JSON", lookup: { stdout: "<html>" }, reason: /Malformed JSON/ },
    {
      name: "the answer has no pull requests",
      lookup: { stdout: '{"data":{"repository":null}}' },
      reason: /no list of open pull requests/,
    },
  ];
  for (const { name, lookup, reason } of failures) {
    it(`starts the run and gives the reason when ${name}`, async () => {
      const overlap = await readOverlap("Fix src/a.ts", { lookup });
      assert.equal(overlap.lookup, "failed");
      assert.match("reason" in overlap ? overlap.reason : "", reason);
    });
  }

  it("keeps the failure of a start that GitHub refused", async () => {
    const { failed, started } = await startOverMcp("Fix src/a.ts", {
      dispatch: { exitCode: 1, stderr: "gh: Bad input (HTTP 422)" },
    });
    assert.equal(failed, true);
    assert.match(String(started.error), /HTTP 422/);
  });

  it("is left out of a read-only run", async () => {
    const { started, lookups } = await startOverMcp(
      "Review src/a.ts",
      {},
      "start_readonly_cloud_run",
    );
    assert.deepEqual(started, STARTED_RUN);
    assert.deepEqual(lookups, []);
  });

  it("is described in the help text", () => {
    assert.match(HELP_TEXT, /open pull requests/);
  });
});
