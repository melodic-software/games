import { constants } from "node:http2";

import { asNumber, asString, type GhRunner, parseJsonObject } from "./gh-cli-transport.ts";
import { type ReadRequest, readResource, type UnavailableReading } from "./gh-http-response.ts";
import type { RunSummary } from "./port-types.ts";

const COMPLETED_RUN_STATUS = "completed";

export type RunStatusReading =
  | {
      readonly kind: "changed";
      readonly run: RunSummary;
      readonly etag?: string | undefined;
      readonly prNumber?: number | undefined;
    }
  | { readonly kind: "unchanged" }
  | UnavailableReading;

export function toRunSummary(run: Record<string, unknown>, runId: number): RunSummary {
  return {
    id: asNumber(run.id) ?? runId,
    name: asString(run.name),
    status: asString(run.status),
    conclusion: typeof run.conclusion === "string" ? run.conclusion : null,
    htmlUrl: asString(run.html_url),
  };
}

export function isRunCompleted(run: Pick<RunSummary, "status">): boolean {
  return run.status.toLowerCase() === COMPLETED_RUN_STATUS;
}

function firstPrNumber(run: Record<string, unknown>): number | undefined {
  const linked = Array.isArray(run.pull_requests)
    ? (run.pull_requests as readonly Record<string, unknown>[])
    : [];
  return linked
    .map((pr) => asNumber(pr.number))
    .find((num) => num !== undefined && Number.isSafeInteger(num) && num > 0);
}

/**
 * Reads one workflow run. Passing the previous `etag` makes the request conditional, and
 * GitHub does not charge an unchanged response to the hourly limit.
 */
export async function readRunStatus(
  runner: GhRunner,
  request: ReadRequest & {
    readonly repository: string;
    readonly runId: number;
    readonly etag?: string | undefined;
  },
): Promise<RunStatusReading> {
  const args = [
    "api",
    "--include",
    `/repos/${request.repository}/actions/runs/${request.runId}`,
    ...(request.etag === undefined ? [] : ["-H", `If-None-Match: ${request.etag}`]),
  ];
  const reading = await readResource(runner, args, request);
  if (reading.kind !== "response") {
    return reading;
  }
  const { response } = reading;
  if (response.status === constants.HTTP_STATUS_NOT_MODIFIED) {
    return { kind: "unchanged" };
  }

  const run = parseJsonObject(response.body, "run metadata");
  return {
    kind: "changed",
    run: toRunSummary(run, request.runId),
    etag: response.headers.get("etag"),
    prNumber: firstPrNumber(run),
  };
}
