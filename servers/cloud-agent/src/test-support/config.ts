import type { ResolvedCloudAgentConfig } from "../config.ts";

export const TEST_REPOSITORY = "acme/demo-app";
export const TEST_CONTEXT_REPOSITORY = "acme/lib-a";
export const TEST_WORKFLOW = "on-ad-hoc-agent.yml";
export const TEST_REF = "main";
export const TEST_RUN_ID = 4001;
export const STARTED_RUN = {
  repository: TEST_REPOSITORY,
  runId: TEST_RUN_ID,
  url: `https://github.com/${TEST_REPOSITORY}/actions/runs/${TEST_RUN_ID}`,
};
export const STARTED_DRAFT_PR_RUN = {
  ...STARTED_RUN,
  otherActiveDraftPrRuns: 0,
  overlappingWork: { lookup: "skipped", reason: "The task names no file or folder to compare." },
};

export const TEST_CONFIG: ResolvedCloudAgentConfig = {
  source: "file",
  configPath: "/var/configs/cloud-agent.json",
  repositories: [TEST_REPOSITORY],
  allowedWorkflows: [TEST_WORKFLOW],
  ghCommand: "gh",
  defaultTimeoutMs: 30_000,
  apiReserve: 0,
  publicStartsEnabled: true,
};
