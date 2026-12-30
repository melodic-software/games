import { asString, type GhRunner, parseJsonObject, splitRepo } from "./gh-cli-transport.ts";
import { type ReadRequest, readResource, type UnavailableReading } from "./gh-http-response.ts";
import type { PrOutcome, PrProgress } from "./port-types.ts";

const PROGRESS_QUERY = `query($owner:String!,$name:String!,$number:Int!,$after:String){
  repository(owner:$owner,name:$name){pullRequest(number:$number){
    title state isDraft url mergeStateStatus isInMergeQueue autoMergeRequest{enabledAt}
    reviewDecision reviewThreads(last:100){nodes{isResolved}}
    timelineItems(last:1,itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT,REMOVED_FROM_MERGE_QUEUE_EVENT]){
      nodes{... on RemovedFromMergeQueueEvent{createdAt reason}}}
    commits(last:1){nodes{commit{committedDate statusCheckRollup{contexts(first:100,after:$after){
      pageInfo{hasNextPage endCursor}
      nodes{
        ... on CheckRun{databaseId name conclusion detailsUrl
          isRequired(pullRequestNumber:$number) checkSuite{status workflowRun{workflow{name}}}}
        ... on StatusContext{context state createdAt targetUrl
          isRequired(pullRequestNumber:$number)}}}}}}}
  }}}`;

const FAILED_RESULTS: ReadonlySet<string> = new Set([
  "FAILURE",
  "ERROR",
  "TIMED_OUT",
  "CANCELLED",
  "ACTION_REQUIRED",
  "STARTUP_FAILURE",
]);
const PENDING_RESULTS: ReadonlySet<string> = new Set(["", "PENDING", "EXPECTED"]);
const PASSED_STATES: ReadonlySet<string> = new Set(["CLEAN", "HAS_HOOKS", "UNSTABLE", "DRAFT"]);
const OPEN_REVIEW_DECISIONS: ReadonlySet<string> = new Set([
  "REVIEW_REQUIRED",
  "CHANGES_REQUESTED",
]);

interface CheckNode {
  readonly databaseId?: number;
  readonly name?: string;
  readonly context?: string;
  readonly conclusion?: string | null;
  readonly state?: string;
  readonly createdAt?: string;
  readonly detailsUrl?: string | null;
  readonly targetUrl?: string | null;
  readonly isRequired?: boolean;
  readonly checkSuite?: {
    readonly status?: string;
    readonly workflowRun?: { readonly workflow?: { readonly name?: string } } | null;
  } | null;
}

interface PullRequestNode {
  readonly title?: string;
  readonly state?: string;
  readonly isDraft?: boolean;
  readonly url?: string;
  readonly mergeStateStatus?: string;
  readonly isInMergeQueue?: boolean;
  readonly autoMergeRequest?: unknown;
  readonly reviewDecision?: string | null;
  readonly reviewThreads?: { readonly nodes?: readonly { readonly isResolved: boolean }[] };
  readonly timelineItems?: {
    readonly nodes?: readonly { readonly createdAt?: string; readonly reason?: string | null }[];
  };
  readonly commits?: {
    readonly nodes?: readonly {
      readonly commit: {
        readonly committedDate?: string;
        readonly statusCheckRollup?: {
          readonly contexts: {
            readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null };
            readonly nodes: readonly CheckNode[];
          };
        } | null;
      };
    }[];
  };
}

export type PrProgressReading =
  { readonly kind: "changed"; readonly progress: PrProgress } | UnavailableReading;

type PageReading = { readonly kind: "page"; readonly node: PullRequestNode } | UnavailableReading;

interface ProgressRequest extends ReadRequest {
  readonly repository: string;
  readonly prNumber: number;
}

const checkName = (check: CheckNode) => check.name ?? check.context ?? "";

const ageOrder = (check: CheckNode) => check.databaseId ?? Date.parse(check.createdAt ?? "");

function newestOfEachCheck(checks: readonly CheckNode[]): readonly CheckNode[] {
  const newest = new Map<string, CheckNode>();
  for (const check of checks) {
    const key = JSON.stringify([
      check.checkSuite?.workflowRun?.workflow?.name,
      check.name,
      check.context,
    ]);
    const known = newest.get(key);
    if (known === undefined || ageOrder(check) >= ageOrder(known)) {
      newest.set(key, check);
    }
  }
  return [...newest.values()];
}

function toProgress(
  prNumber: number,
  node: PullRequestNode,
  allChecks: readonly CheckNode[],
): PrProgress {
  const checks = newestOfEachCheck(allChecks);
  const resultOf = (check: CheckNode) => check.conclusion ?? check.state ?? "";
  const removal = node.timelineItems?.nodes?.[0];
  const committedDate = node.commits?.nodes?.[0]?.commit.committedDate ?? "";
  const leftQueue =
    node.state === "OPEN" && Date.parse(removal?.createdAt ?? "") > Date.parse(committedDate);
  return {
    number: prNumber,
    title: asString(node.title),
    state: asString(node.state),
    isDraft: node.isDraft === true,
    mergeStateStatus: asString(node.mergeStateStatus),
    url: asString(node.url),
    isInMergeQueue: node.isInMergeQueue === true,
    hasAutoMerge: Boolean(node.autoMergeRequest),
    needsReview:
      OPEN_REVIEW_DECISIONS.has(node.reviewDecision ?? "") ||
      (node.reviewThreads?.nodes ?? []).some((thread) => !thread.isResolved),
    failedChecks: checks
      .filter((check) => FAILED_RESULTS.has(resultOf(check)))
      .map((check) => ({
        name: checkName(check),
        url: check.detailsUrl ?? check.targetUrl ?? "",
        isRequired: check.isRequired === true,
      })),
    pendingChecks: checks.filter((check) => PENDING_RESULTS.has(resultOf(check))).length,
    hasRunningWorkflow: checks.some(
      ({ checkSuite }) => checkSuite?.workflowRun && checkSuite.status !== "COMPLETED",
    ),
    ...(leftQueue ? { queueRemovalReason: removal?.reason ?? "no reason given" } : {}),
  };
}

async function readPage(
  runner: GhRunner,
  request: ProgressRequest,
  after: string | null,
): Promise<PageReading> {
  const { owner, name } = splitRepo(request.repository);
  const args = [
    ...["api", "graphql", "--include"],
    ...["-f", `query=${PROGRESS_QUERY}`, "-f", `owner=${owner}`, "-f", `name=${name}`],
    ...["-F", `number=${request.prNumber}`],
    ...(after === null ? [] : ["-f", `after=${after}`]),
  ];
  const reading = await readResource(runner, args, request);
  if (reading.kind !== "response") {
    return reading;
  }
  const document = parseJsonObject(reading.response.body, "pull request progress") as {
    readonly data?: {
      readonly repository?: { readonly pullRequest?: PullRequestNode | null } | null;
    };
  };
  const node = document.data?.repository?.pullRequest;
  return node ? { kind: "page", node } : { kind: "failed", detail: "GitHub sent no pull request." };
}

/** One query costs 1 point of the GraphQL limit, for up to 100 checks. */
export async function readPrProgress(
  runner: GhRunner,
  request: ProgressRequest,
): Promise<PrProgressReading> {
  const checks: CheckNode[] = [];
  let after: string | null = null;
  for (;;) {
    const page: PageReading = await readPage(runner, request, after);
    if (page.kind !== "page") {
      return page;
    }
    const contexts = page.node.commits?.nodes?.[0]?.commit.statusCheckRollup?.contexts;
    checks.push(...(contexts?.nodes ?? []));
    if (!contexts?.pageInfo.hasNextPage) {
      return { kind: "changed", progress: toProgress(request.prNumber, page.node, checks) };
    }
    after = contexts.pageInfo.endCursor;
  }
}

function isRunning(pr: PrProgress): boolean {
  return pr.pendingChecks > 0 || pr.hasRunningWorkflow;
}

const isBeingMerged = (pr: PrProgress) => pr.queueRemovalReason === "merged";

/** True when only GitHub's own update is missing; no event reports it reliably. */
export function isStateDelayed(pr: PrProgress): boolean {
  const isCalculating = pr.mergeStateStatus === "UNKNOWN" && !pr.isInMergeQueue && !isRunning(pr);
  return isCalculating || isBeingMerged(pr);
}

/** Undefined while GitHub can still move the pull request on without anyone's help. */
export function settlePr(pr: PrProgress): PrOutcome | undefined {
  if (pr.state === "MERGED") {
    return "merged";
  }
  if (pr.state === "CLOSED") {
    return "closed";
  }
  if (isBeingMerged(pr)) {
    return undefined;
  }
  if (pr.mergeStateStatus === "DIRTY") {
    return "merge-conflict";
  }
  if (pr.failedChecks.some((check) => check.isRequired)) {
    return "checks-failed";
  }
  if (pr.isInMergeQueue) {
    return undefined;
  }
  if (!isRunning(pr) && pr.needsReview && pr.mergeStateStatus === "BLOCKED") {
    return "needs-review";
  }
  if (pr.hasAutoMerge) {
    return undefined;
  }
  if (pr.queueRemovalReason !== undefined) {
    return "left-merge-queue";
  }
  if (isRunning(pr)) {
    return undefined;
  }
  if (pr.failedChecks.length > 0) {
    return "checks-failed";
  }
  return PASSED_STATES.has(pr.mergeStateStatus) ? "checks-passed" : undefined;
}
