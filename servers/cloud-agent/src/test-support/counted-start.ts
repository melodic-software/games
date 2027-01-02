import { createHash } from "node:crypto";

import { DiagnosticError, type ExecPort } from "@melodic-software/github-cli";

import { CloudAgentError, createCloudAgentService } from "../core.ts";
import { TEST_CONFIG, TEST_REPOSITORY, TEST_RUN_ID, TEST_WORKFLOW } from "./config.ts";
import { PUBLIC_FACTS } from "./facts-command.ts";

const MAX_ACTIVE_TOTAL = 6;
const REPOSITORIES = [
  TEST_REPOSITORY,
  ...Array.from({ length: 16 }, (_, index) => `acme/app-${index}`),
];

export interface StartRequest {
  readonly activeRuns: Readonly<Record<string, number>>;
}

export interface StartReport {
  readonly outcome: string;
  readonly countedCalls: readonly string[];
}

function toGhOutput(
  args: readonly string[],
  status: number,
  headers: Readonly<Record<string, string>>,
  body: string,
) {
  const head = Object.entries({ ...headers, "X-Ratelimit-Remaining": 4_000 })
    .map(([name, value]) => `${name}: ${value}\r\n`)
    .join("");
  return {
    stdout: args.includes("--include") ? `HTTP/2.0 ${status} X\r\n${head}\r\n${body}` : body,
    stderr: status === 200 ? "" : `gh: HTTP ${status}`,
    exitCode: status === 200 ? 0 : 1,
  };
}

function openCountingGitHub({ activeRuns }: StartRequest) {
  const countedCalls: string[] = [];
  const exec: ExecPort = {
    async execFile(command, args) {
      if (command === "facts") {
        return { stdout: JSON.stringify(PUBLIC_FACTS), stderr: "", exitCode: 0 };
      }
      const endpoint = args.find((arg) => arg.startsWith("/")) ?? "";
      const repository = /^\/repos\/([^/]+\/[^/]+)\//.exec(endpoint)?.[1] ?? "";
      if (endpoint === "/user" || endpoint.endsWith("/dispatches")) {
        countedCalls.push(endpoint);
        const body = JSON.stringify({ workflow_run_id: TEST_RUN_ID });
        return toGhOutput(args, 200, { "X-Ratelimit-Reset": "1893456000" }, body);
      }
      const runs = Array.from({ length: activeRuns[repository] ?? 0 }, (_, id) => ({
        id,
        status: "in_progress",
      }));
      const body = JSON.stringify({ workflow_runs: runs });
      const etag = `"${createHash("sha256").update(body).digest("hex")}"`;
      if (args.includes(`If-None-Match: ${etag}`)) {
        return toGhOutput(args, 304, { Etag: etag }, "");
      }
      countedCalls.push(endpoint);
      return toGhOutput(args, 200, { Etag: etag }, body);
    },
  };
  return { exec, countedCalls };
}

async function startOnce(request: StartRequest): Promise<StartReport> {
  const { exec, countedCalls } = openCountingGitHub(request);
  const service = createCloudAgentService({
    config: {
      ...TEST_CONFIG,
      repositories: REPOSITORIES,
      apiReserve: 500,
      factsCommand: ["facts"],
      maxActiveTotal: MAX_ACTIVE_TOTAL,
      draftPrRun: { workflow: TEST_WORKFLOW, maxActivePerRepository: 2 },
    },
    exec,
  });
  try {
    await service.startBoundedRun("draftPrRun", {
      repository: TEST_REPOSITORY,
      title: "Check the title",
      task: "Change it",
    });
    return { outcome: "STARTED", countedCalls };
  } catch (error) {
    if (error instanceof CloudAgentError && error.reasons !== undefined) {
      return { outcome: error.reasons.map(({ message }) => message).join(), countedCalls };
    }
    return {
      outcome: error instanceof DiagnosticError ? error.message : String(error),
      countedCalls,
    };
  }
}

process.once("message", async (request: StartRequest) => {
  process.send?.(await startOnce(request));
  process.disconnect();
});
process.send?.("ready");
