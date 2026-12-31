import { isId, namespace, newIdAlsoOnPlainHttp } from "./annotation.ts";
import { claimOf } from "./callout.ts";
import type { Callout, Comment, Target } from "./generated/feedback-log.ts";
import { withName } from "./selectors.ts";

type TargetHere = Omit<Target, "state">;
export const toolSource = `${namespace}tool`;

export const aboutCallout = (callout: Callout, page: string): TargetHere => ({
  type: "SpecificResource",
  id: newIdAlsoOnPlainHttp(),
  source: callout.id,
  scope: page,
  selector: [{ type: "TextQuoteSelector", exact: claimOf(callout) }],
});
export const answerTo = (
  callout: Callout,
  { page, isThingThere }: { readonly page: string; readonly isThingThere: boolean },
): TargetHere => {
  const [{ state: _, ...thing }] = callout.target;
  return isThingThere
    ? {
        ...thing,
        id: newIdAlsoOnPlainHttp(),
        source: typeof thing.scope === "object" ? thing.source : page,
        "sf:covers": [callout.id],
      }
    : aboutCallout(callout, page);
};
export const aboutTool = (name: string, page: string): TargetHere => ({
  type: "SpecificResource",
  id: newIdAlsoOnPlainHttp(),
  source: toolSource,
  scope: page,
  selector: [withName(name)],
});

export const coveredCallouts = ({
  "sf:covers": covers,
}: Pick<Target, "sf:covers">): readonly string[] =>
  covers?.filter((one) => typeof one === "string").filter(isId) ?? [];
export const coveredParts = ({
  "sf:covers": covers,
}: Pick<Target, "sf:covers">): readonly string[] =>
  covers?.filter((one) => typeof one === "string").filter((one) => !isId(one)) ?? [];
export const calloutsIn = ({ target }: Comment): readonly string[] => [
  ...new Set(target.flatMap(coveredCallouts)),
];

export function ownKindOf({
  source,
  scope,
}: Pick<Target, "source" | "scope">): "callout" | "tool" | undefined {
  if (typeof scope !== "string") {
    return undefined;
  }
  return source === toolSource ? "tool" : "callout";
}
