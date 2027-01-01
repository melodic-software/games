import { type NewCallout, newCallout, readCallout } from "../core/callout.ts";
import type { AgentSession } from "../core/contracts.ts";
import type { Callout } from "../core/generated/feedback-log.ts";
import type { FeedbackRequest } from "../core/generated/feedback-request.ts";
import { emptyState, merge } from "../core/log.ts";
import { requestOn } from "../core/request-now.ts";
import { pageAt } from "../core/url.ts";

export interface FromAuthor {
  readonly request?: FeedbackRequest;
  readonly callouts?: readonly NewCallout[];
}

const isSame = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other);
function contentOf(callout: Callout): unknown {
  const { evidence, ...said } = readCallout(callout);
  const withoutIds = evidence.map(({ id: _, ...one }) => one);
  return [said, withoutIds, callout.target[0].selector];
}

export async function showFromAuthor(
  agent: Pick<AgentSession, "read" | "request" | "withdraw" | "showCallouts">,
  page: string,
  { request, callouts = [] }: FromAuthor,
): Promise<void> {
  const state = merge(emptyState, (await agent.read()).events);
  const before = requestOn(state, page);
  if (request) {
    if (!isSame(before?.request["sf:request"], request)) {
      await agent.request(page, request);
    }
  } else if (before?.page === pageAt(page) && !before.isFinished) {
    await agent.withdraw(before.request.id);
  }
  const shown = state.calloutsByPage.get(pageAt(page))?.callouts ?? [];
  const wanted = callouts.map((one) => contentOf(newCallout(one, page, "")));
  if (!isSame(shown.map(contentOf), wanted)) {
    await agent.showCallouts(page, callouts);
  }
}
