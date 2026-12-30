import type {
  CheckRunSummary,
  PrCheckItem,
  PrMergeState,
  PrReviewDecision,
  PrSnapshot,
  WorkflowJobRecord,
} from "./ports.ts";

export const FAILED_CONCLUSIONS: ReadonlySet<string> = new Set([
  "failure",
  "timed_out",
  "cancelled",
  "action_required",
  "startup_failure",
  "stale",
]);

const MERGE_STATES: ReadonlyMap<string, PrMergeState> = new Map([
  ["clean", "CLEAN"],
  ["dirty", "DIRTY"],
  ["blocked", "BLOCKED"],
  ["behind", "BEHIND"],
  ["unstable", "UNSTABLE"],
  ["draft", "DRAFT"],
  ["has_hooks", "HAS_HOOKS"],
]);

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const strOf = (v: unknown): string => (typeof v === "string" ? v : "");
const numOf = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;

export function deriveReviewDecision(rawReviews: readonly unknown[]): PrReviewDecision {
  const latest = new Map<string, string>();
  for (const item of rawReviews) {
    if (!isRecord(item)) {
      continue;
    }
    const state = strOf(item.state).toUpperCase();
    const login = isRecord(item.user) ? strOf(item.user.login) : "";
    if (
      login.length > 0 &&
      (state === "APPROVED" || state === "CHANGES_REQUESTED" || state === "DISMISSED")
    ) {
      latest.set(login, state);
    }
  }
  const values = [...latest.values()];
  if (values.includes("CHANGES_REQUESTED")) {
    return "CHANGES_REQUESTED";
  }
  return values.includes("APPROVED") ? "APPROVED" : "NONE";
}

function parseCheckEntry(
  raw: unknown,
): { readonly id: number; readonly item: PrCheckItem } | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const name = strOf(raw.name);
  if (name.length === 0) {
    return undefined;
  }
  const status = strOf(raw.status).toLowerCase();
  const conclusion = typeof raw.conclusion === "string" ? raw.conclusion.toLowerCase() : null;
  const state =
    status === "completed"
      ? conclusion !== null && FAILED_CONCLUSIONS.has(conclusion)
        ? "failed"
        : "passed"
      : "pending";
  return {
    id: numOf(raw.id) ?? 0,
    item: { name, state, conclusion, url: strOf(raw.html_url), isRequired: false },
  };
}

export function mapCheckItems(rawChecks: readonly unknown[]): readonly PrCheckItem[] {
  const newest = new Map<string, { readonly id: number; readonly item: PrCheckItem }>();
  for (const raw of rawChecks) {
    const parsed = parseCheckEntry(raw);
    if (parsed === undefined) {
      continue;
    }
    const prev = newest.get(parsed.item.name);
    if (prev === undefined || parsed.id >= prev.id) {
      newest.set(parsed.item.name, parsed);
    }
  }
  return [...newest.values()].map((entry) => entry.item);
}

export const PR_SETTLEMENT_GRAPHQL_QUERY = `
query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      mergeQueueEntry { id }
      reviewThreads(first: 100) {
        nodes { isResolved }
      }
    }
  }
}`.trim();

export function buildPrGraphqlArgs(
  owner: string,
  name: string,
  prNumber: number,
): readonly string[] {
  return [
    "api",
    "graphql",
    "-f",
    `query=${PR_SETTLEMENT_GRAPHQL_QUERY}`,
    "-F",
    `owner=${owner}`,
    "-F",
    `name=${name}`,
    "-F",
    `number=${prNumber}`,
  ];
}

export interface PrSnapshotExtras {
  readonly commitStatuses?: readonly unknown[] | undefined;
  readonly unresolvedThreads?: number | undefined;
  readonly isInMergeQueue?: boolean | undefined;
}

export function parsePrGraphqlExtras(raw: unknown): {
  readonly unresolvedThreads: number;
  readonly isInMergeQueue: boolean;
} {
  if (!isRecord(raw) || !isRecord(raw.data) || !isRecord(raw.data.repository)) {
    return { unresolvedThreads: 0, isInMergeQueue: false };
  }
  const pr = raw.data.repository.pullRequest;
  if (!isRecord(pr)) {
    return { unresolvedThreads: 0, isInMergeQueue: false };
  }
  const isInMergeQueue = pr.mergeQueueEntry !== null && pr.mergeQueueEntry !== undefined;
  const threads =
    isRecord(pr.reviewThreads) && Array.isArray(pr.reviewThreads.nodes)
      ? pr.reviewThreads.nodes
      : [];
  const unresolvedThreads = threads.filter((t) => isRecord(t) && t.isResolved === false).length;
  return { unresolvedThreads, isInMergeQueue };
}

function parseCommitStatusEntry(
  raw: unknown,
): { readonly id: number; readonly item: PrCheckItem } | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const name = strOf(raw.context);
  if (name.length === 0) {
    return undefined;
  }
  const rawState = strOf(raw.state).toLowerCase();
  const state: PrCheckItem["state"] =
    rawState === "success"
      ? "passed"
      : rawState === "failure" || rawState === "error"
        ? "failed"
        : "pending";
  return {
    id: numOf(raw.id) ?? 0,
    item: {
      name,
      state,
      conclusion: rawState.length > 0 ? rawState : null,
      url: strOf(raw.target_url),
      isRequired: false,
    },
  };
}

function mapCommitStatusItems(rawStatuses: readonly unknown[]): readonly PrCheckItem[] {
  const newest = new Map<string, { readonly id: number; readonly item: PrCheckItem }>();
  for (const raw of rawStatuses) {
    const parsed = parseCommitStatusEntry(raw);
    if (parsed === undefined) {
      continue;
    }
    const prev = newest.get(parsed.item.name);
    if (prev === undefined || parsed.id >= prev.id) {
      newest.set(parsed.item.name, parsed);
    }
  }
  return [...newest.values()].map((entry) => entry.item);
}

export function toPrSnapshot(
  pr: Record<string, unknown>,
  prNumber: number,
  rawChecks: readonly unknown[],
  rawReviews: readonly unknown[],
  extras: PrSnapshotExtras = {},
): PrSnapshot {
  const headSha = isRecord(pr.head) ? strOf(pr.head.sha) : "";
  const state =
    pr.merged === true ? "MERGED" : strOf(pr.state).toLowerCase() === "closed" ? "CLOSED" : "OPEN";
  const checkRuns = mapCheckItems(rawChecks);
  const statusItems = mapCommitStatusItems(extras.commitStatuses ?? []);
  return {
    number: numOf(pr.number) ?? prNumber,
    title: strOf(pr.title),
    state,
    isDraft: pr.draft === true,
    headSha,
    url: strOf(pr.html_url),
    mergeState: MERGE_STATES.get(strOf(pr.mergeable_state).toLowerCase()) ?? "UNKNOWN",
    reviewDecision: deriveReviewDecision(rawReviews),
    unresolvedThreads: extras.unresolvedThreads ?? 0,
    isInMergeQueue: extras.isInMergeQueue ?? false,
    hasAutoMerge: pr.auto_merge !== null && pr.auto_merge !== undefined,
    checks: [...checkRuns, ...statusItems],
  };
}

export function toCheckRunSummaries(rows: readonly unknown[]): readonly CheckRunSummary[] {
  return rows.flatMap((row): readonly CheckRunSummary[] => {
    if (!isRecord(row)) {
      return [];
    }
    const id = numOf(row.id);
    const name = strOf(row.name);
    if (id === undefined || name.length === 0) {
      return [];
    }
    const annotationsCount = isRecord(row.output) ? (numOf(row.output.annotations_count) ?? 0) : 0;
    const conclusion = typeof row.conclusion === "string" ? row.conclusion : null;
    return [{ id, name, status: strOf(row.status), conclusion, annotationsCount }];
  });
}

export function toWorkflowJobRecords(rows: readonly unknown[]): readonly WorkflowJobRecord[] {
  return rows.flatMap((row): readonly WorkflowJobRecord[] => {
    if (!isRecord(row)) {
      return [];
    }
    const id = numOf(row.id);
    const name = strOf(row.name);
    if (id === undefined || name.length === 0) {
      return [];
    }
    const conclusion = typeof row.conclusion === "string" ? row.conclusion : null;
    return [{ id, name, status: strOf(row.status), conclusion }];
  });
}
