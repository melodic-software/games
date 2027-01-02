import { isAround } from "./around.ts";
import { originOf } from "./compose.ts";
import type { Comment, Target } from "./generated/feedback-log.ts";
import { ownKindOf } from "./own-targets.ts";
import { coveredBy, readSelectors, type Selectors, thingsOf } from "./selectors.ts";
import { pageAt } from "./url.ts";

type Place = Pick<Target, "source" | "selector" | "scope" | "sf:covers">;

function thingOf(selectors: Selectors | undefined, isAllOfIt = true): string {
  const { path, quote, name } = readSelectors(selectors);
  const exact = isAllOfIt ? `[${quote?.exact}]` : quote?.exact;
  const said = quote ? `"${quote.prefix ?? ""}${exact}${quote.suffix ?? ""}"` : undefined;
  return [path, said, name].filter(Boolean).join(", ") || "the whole page";
}

const ownKinds = { callout: "your callout", tool: "the feedback tool," };
const articles = { point: "a", rectangle: "a", ellipse: "an", drawing: "a" } as const;

type ClaimsById = ReadonlyMap<string, string>;

function claimedBy(target: Target, isDrawn: boolean, claims: ClaimsById): string {
  const said = coveredBy(target).callouts.map(
    (id) => `${ownKinds.callout} "${claims.get(id) ?? id}"`,
  );
  return said.length > 0 ? ` ${isDrawn ? "over" : "and"} ${said.join(" and ")}` : "";
}

function markedOn(target: Place): string {
  const { selector } = target;
  const own = ownKindOf(target);
  if (own) {
    return `${ownKinds[own]} ${thingOf(selector)}`;
  }
  const { path, shape, seconds } = readSelectors(selector);
  const time = seconds === undefined ? "" : ` at ${seconds} s`;
  const drawn = shape ? `${articles[shape.kind]} ${shape.kind}` : "";
  const things = thingsOf(target);
  const { parts, namesOfObjects } = coveredBy(target);
  const inside = [...parts, ...namesOfObjects];
  if (shape && inside.length === 0 && (things.length > 1 || isAround(shape))) {
    const container = things.length > 1 ? `, in ${path}` : "";
    return `${drawn} around ${things.map((one) => thingOf(one)).join(" and ")}${container}${time}`;
  }
  return `${drawn && `${drawn} in `}${thingOf(selector, inside.length === 0)}${onAll(inside)}${time}`;
}
const onAll = (names: readonly string[]): string =>
  names.length > 0 ? ` on ${names.join(" and ")}` : "";
const endOf = ({ selector, "sf:covers": covers = [] }: Pick<Target, "selector" | "sf:covers">) =>
  thingOf(selector) + onAll(coveredBy({ "sf:covers": covers }).namesOfObjects);

function aboutTarget(comment: Comment, target: Target, claims: ClaimsById): string {
  const from = originOf(comment, target);
  const what = from ? `an arrow from ${endOf(from)} to ${endOf(target)}` : markedOn(target);
  const isDrawn = from !== undefined || readSelectors(target.selector).shape !== undefined;
  return withFrames(what + claimedBy(target, isDrawn, claims), target);
}
function withFrames(what: string, { scope }: Place): string {
  const frames = typeof scope === "object" ? scope : [];
  const outside = frames.map(({ selector }) => `in the frame ${readSelectors(selector).path}`);
  return [what, ...outside].join(", ");
}
export const aboutPlace = (place: Place): string => withFrames(markedOn(place), place);

export const aboutOf = (comment: Comment, claims: ClaimsById): string =>
  comment.target.map((target) => aboutTarget(comment, target, claims)).join("; ");

export function pageOf({ target: [{ source, scope }] }: Comment): string {
  const around = typeof scope === "object" ? scope.at(-1)?.source : scope;
  return pageAt(around ?? source);
}
