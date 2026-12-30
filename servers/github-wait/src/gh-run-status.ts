import { constants } from "node:http2";

import {
  asNumber,
  type GhRunner,
  parseJsonObject,
  type ReadRequest,
  type RunSummary,
  readResource,
  toRunSummary,
  type UnavailableReading,
} from "@melodic-software/github-cli";

export type RunStatusReading =
  | {
      readonly kind: "changed";
      readonly run: RunSummary;
      readonly etag?: string | undefined;
      readonly prNumber?: number | undefined;
    }
  | { readonly kind: "unchanged" }
  | UnavailableReading;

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
