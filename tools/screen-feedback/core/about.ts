import { pageAt } from "./address.ts";
import { isId } from "./annotation.ts";
import { originOf } from "./compose.ts";
import type { Comment, Target } from "./generated/feedback-log.ts";
import { ownKindOf } from "./own-targets.ts";
import { readSelectors, type Selectors } from "./selectors.ts";
import { kindOf } from "./shapes.ts";

function thingOf(selectors: Selectors | undefined, isAllOfIt = true): string {
  const { path, quote, name } = readSelectors(selectors);
  const exact = isAllOfIt ? `[${quote?.exact}]` : quote?.exact;
  const said = quote ? `"${quote.prefix ?? ""}${exact}${quote.suffix ?? ""}"` : undefined;
  return [path, said, name].filter(Boolean).join(", ") || "the whole page";
}

const ownKinds = { callout: "your callout", tool: "the feedback tool," };

type ClaimsById = ReadonlyMap<string, string>;

function claimedBy(target: Target, isDrawn: boolean, claims: ClaimsById): string {
  const covered = target["sf:covers"]?.filter(isId) ?? [];
  const said = covered.map((id) => `${ownKinds.callout} "${claims.get(id) ?? id}"`);
  return said.length > 0 ? ` ${isDrawn ? "over" : "and"} ${said.join(" and ")}` : "";
}

function markedOn(target: Target): string {
  const { selector, "sf:covers": covers } = target;
  const own = ownKindOf(target);
  if (own) {
    return `${ownKinds[own]} ${thingOf(selector)}`;
  }
  const { shape, seconds } = readSelectors(selector);
  const drawn = shape ? `a ${kindOf(shape)} in ` : "";
  const isPoint = shape && kindOf(shape) === "point";
  const things = covers?.filter((one) => !isId(one)) ?? [];
  const around = things.length > 0 ? ` ${isPoint ? "on" : "around"} ${things.join(" and ")}` : "";
  const time = seconds === undefined ? "" : ` at ${seconds} s`;
  return `${drawn}${thingOf(selector, things.length === 0)}${around}${time}`;
}

function aboutTarget(comment: Comment, target: Target, claims: ClaimsById): string {
  const from = originOf(comment, target);
  const what = from
    ? `an arrow from ${thingOf(from.selector)} to ${thingOf(target.selector)}`
    : markedOn(target);
  const frames = typeof target.scope === "object" ? target.scope : [];
  const outside = frames.map(({ selector }) => `in the frame ${readSelectors(selector).path}`);
  const isDrawn = from !== undefined || readSelectors(target.selector).shape !== undefined;
  return [what + claimedBy(target, isDrawn, claims), ...outside].join(", ");
}

export const aboutOf = (comment: Comment, claims: ClaimsById): string =>
  comment.target.map((target) => aboutTarget(comment, target, claims)).join("; ");

export function pageOf({ target: [{ source, scope }] }: Comment): string {
  const around = typeof scope === "object" ? scope.at(-1)?.source : scope;
  return pageAt(around ?? source);
}
