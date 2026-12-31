import { newIdAlsoOnPlainHttp } from "./annotation.ts";
import { claimOf } from "./callout.ts";
import type { Callout, Target } from "./generated/feedback-log.ts";
import { withName } from "./selectors.ts";

type TargetHere = Omit<Target, "state">;
export const toolSource = "urn:screen-feedback:tool";

/** The agent can replace a callout, so its words come along. */
export const aboutCallout = (callout: Callout, page: string): TargetHere => ({
  type: "SpecificResource",
  id: newIdAlsoOnPlainHttp(),
  source: callout.id,
  scope: page,
  selector: [{ type: "TextQuoteSelector", exact: claimOf(callout) }],
});
/** A part of the tool itself, by its role and name. */
export const aboutTool = (name: string, page: string): TargetHere => ({
  type: "SpecificResource",
  id: newIdAlsoOnPlainHttp(),
  source: toolSource,
  scope: page,
  selector: [withName(name)],
});

/** What the tool shows itself, and not the page: a callout, or a part of the tool. */
export function ownKindOf({ source, scope }: Target): "callout" | "tool" | undefined {
  if (typeof scope !== "string") {
    return undefined;
  }
  return source === toolSource ? "tool" : "callout";
}
