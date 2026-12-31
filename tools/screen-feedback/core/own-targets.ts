import { newIdAlsoOnPlainHttp } from "./annotation.ts";
import { claimOf } from "./callout.ts";
import type { Callout, Target } from "./generated/feedback-log.ts";
import { withName } from "./selectors.ts";

type TargetHere = Omit<Target, "state">;
export const toolSource = "urn:screen-feedback:tool";

export const aboutCallout = (callout: Callout, page: string): TargetHere => ({
  type: "SpecificResource",
  id: newIdAlsoOnPlainHttp(),
  source: callout.id,
  scope: page,
  selector: [{ type: "TextQuoteSelector", exact: claimOf(callout) }],
});
export const aboutTool = (name: string, page: string): TargetHere => ({
  type: "SpecificResource",
  id: newIdAlsoOnPlainHttp(),
  source: toolSource,
  scope: page,
  selector: [withName(name)],
});

export function ownKindOf({ source, scope }: Target): "callout" | "tool" | undefined {
  if (typeof scope !== "string") {
    return undefined;
  }
  return source === toolSource ? "tool" : "callout";
}
