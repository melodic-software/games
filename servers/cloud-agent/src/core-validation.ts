import { assertPositiveInt } from "@melodic-software/github-cli";

import {
  assertRepositoryAllowed,
  assertWorkflowAllowed,
  type ResolvedCloudAgentConfig,
} from "./config.ts";
import { DEFAULT_REF, type DelegateCloudIssueInput } from "./core-types.ts";
import {
  assertCallerInputKey,
  assertNoWorkflowOptions,
  type BoundedRunKind,
  planContextDispatch,
} from "./dispatch-context.ts";
import { CloudAgentError } from "./errors.ts";

const VALID_REF = /^[A-Za-z0-9._/-]{1,256}$/;
const REF_OUTSIDE_BRANCHES = /^(?:-|refs\/|pull\/|[0-9a-f]{40}$)/i;
const UNSAFE_CHARS = /[\0\r\n]/;

function isValidRef(ref: string): boolean {
  return VALID_REF.test(ref) && !ref.includes("..");
}

export function assertValidRef(ref: string): string {
  const trimmed = ref.trim();
  if (!isValidRef(trimmed)) {
    throw new CloudAgentError("USAGE", `Invalid git ref "${ref}".`);
  }
  return trimmed;
}

/** Refuses the other names that git resolves, because a pull request ref or a commit can come from a fork. */
export function assertValidBranch(branch: string): string {
  const trimmed = branch.trim();
  if (!isValidRef(trimmed) || REF_OUTSIDE_BRANCHES.test(trimmed)) {
    throw new CloudAgentError(
      "USAGE",
      `Invalid branch "${branch}".`,
      "Give the short name of a branch of the same repository, not a full ref, a pull request ref or a commit SHA. Only letters, digits, '.', '_', '/' and '-' work.",
    );
  }
  return trimmed;
}

export function assertValidClosesIssue(kind: BoundedRunKind, closesIssue: number): number {
  if (kind !== "draftPrRun") {
    throw new CloudAgentError(
      "USAGE",
      "Only a draft pull request run can close an issue.",
      "Remove closesIssue, or start a draft pull request run.",
    );
  }
  return assertPositiveInt(closesIssue, "closesIssue");
}

export function sanitizeInputs(
  inputs: Readonly<Record<string, string>> | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (inputs === undefined) {
    return out;
  }
  for (const [key, value] of Object.entries(inputs)) {
    assertCallerInputKey(key);
    if (value.includes("\0")) {
      throw new CloudAgentError("USAGE", `Workflow input "${key}" contains a NUL byte.`);
    }
    out[key] = value;
  }
  return out;
}

function sanitizeLabels(labels: readonly string[] | undefined): string[] {
  if (labels === undefined) {
    return [];
  }
  const out: string[] = [];
  for (const raw of labels) {
    const trimmed = raw.trim();
    if (trimmed === "" || UNSAFE_CHARS.test(trimmed)) {
      throw new CloudAgentError(
        "USAGE",
        `Invalid label "${raw}".`,
        "Labels must be non-empty single-line strings without NUL bytes.",
      );
    }
    out.push(trimmed);
  }
  return out;
}

export function validateDelegateInput(
  config: ResolvedCloudAgentConfig,
  input: DelegateCloudIssueInput,
) {
  const repository = assertRepositoryAllowed(config, input.repository);
  const title = input.title.trim();
  if (title === "" || UNSAFE_CHARS.test(title)) {
    throw new CloudAgentError(
      "USAGE",
      "Invalid issue title.",
      "Title must be a non-empty single-line string without NUL bytes or line breaks.",
    );
  }
  const workflow =
    input.workflow !== undefined && input.workflow.trim() !== ""
      ? assertWorkflowAllowed(config, input.workflow)
      : undefined;
  if (workflow === undefined) {
    assertNoWorkflowOptions(input);
  }
  const parentIssueNumber =
    input.parentIssueNumber === undefined
      ? undefined
      : assertPositiveInt(input.parentIssueNumber, "parentIssueNumber");
  return {
    repository,
    title,
    labels: sanitizeLabels(input.labels),
    triggerLabels: sanitizeLabels(input.triggerLabels),
    workflow,
    parentIssueNumber,
  };
}

export function injectIssueNumberInput(
  baseInputs: Readonly<Record<string, string>>,
  issueNumber: number,
  issueKey: string | undefined,
): Record<string, string> {
  const inputs: Record<string, string> = { ...baseInputs };
  if (issueKey === undefined) {
    return inputs;
  }
  const alreadyPresent =
    inputs[issueKey] !== undefined ||
    inputs["issue-number"] !== undefined ||
    inputs.issue_number !== undefined;
  if (!alreadyPresent) {
    inputs[issueKey] = String(issueNumber);
  }
  return inputs;
}

export function planDelegateDispatch(
  targetRepository: string,
  workflow: string,
  input: DelegateCloudIssueInput,
): {
  readonly workflow: string;
  readonly ref: string;
  readonly issueKey: string | undefined;
  readonly context: ReturnType<typeof planContextDispatch>;
} {
  const ref = assertValidRef(input.ref ?? DEFAULT_REF);
  const includeIssueNumber = input.includeIssueNumberInput ?? true;
  const issueKey = includeIssueNumber ? (input.issueNumberInputKey ?? "issue-number") : undefined;
  if (issueKey !== undefined) {
    assertCallerInputKey(issueKey);
  }
  const context = planContextDispatch({
    targetRepository,
    contextRepos: input.contextRepos,
    prefetchUrls: input.prefetchUrls,
    baseInputs: sanitizeInputs(input.inputs),
  });
  return { workflow, ref, issueKey, context };
}
