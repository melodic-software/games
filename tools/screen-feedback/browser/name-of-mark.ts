import { isAround } from "../core/around.ts";
import { readCallout } from "../core/callout.ts";
import { originOf } from "../core/compose.ts";
import type { Comment, Target } from "../core/generated/feedback-log.ts";
import type { State } from "../core/log.ts";
import { calloutsIn, ownKindOf } from "../core/own-targets.ts";
import { coveredBy, readSelectors, type Selectors, thingsOf } from "../core/selectors.ts";
import { word } from "./strings.ts";

const mostLetters = 40;

export function shortened(text: string): string {
  return text.length > mostLetters ? `${text.slice(0, mostLetters).trimEnd()}…` : text;
}
const lastStep = (path: string): string =>
  path
    .split(" > ")
    .at(-1)
    ?.replace(/^#|:nth-of-type\(\d+\)/g, "") ?? "";

export const nameOfPage = (page: string): string =>
  page.startsWith(`${location.origin}/`) ? page.slice(location.origin.length) : page;

function nameIn(selectors: Selectors): string {
  const { path = "", quote, name } = readSelectors(selectors);
  if (/^html(?: > body)?$/.test(path)) {
    return word("about.thePage");
  }
  return quote?.exact ?? /"([^"]*)"/.exec(name ?? "")?.[1] ?? lastStep(path);
}
export function nameOfThing({ selector }: Pick<Target, "selector">): string {
  if (!selector) {
    return word("about.page");
  }
  const { shape } = readSelectors(selector);
  const name = shortened(nameIn(selector));
  return shape ? word(`about.${shape.kind}`, { name }) : name;
}

export function nameOfMark(comment: Comment): string {
  const [target, ...others] = comment.target;
  const things = thingsOf(target);
  if (things.length === 0) {
    return word("about.page");
  }
  const own = ownKindOf(target);
  const { quote, shape } = readSelectors(target.selector);
  const said = own === "callout" ? quote?.exact.split("\n", 1)[0] : undefined;
  const { namesOfObjects } = coveredBy(target);
  const hasObjects = namesOfObjects.length > 0;
  const names = hasObjects ? namesOfObjects : things.map(nameIn);
  const thing = shortened(said ?? names.join(", "));
  const isAroundIt = things.length > 1 || (shape !== undefined && isAround(shape));
  const isWhole = hasObjects ? shape?.kind === "point" : isAroundIt;
  const drawn = isWhole ? undefined : shape?.kind;
  const kind = originOf(comment, target) ? "arrow" : (own ?? drawn);
  const name = kind ? word(`about.${kind}`, { name: thing }) : thing;
  return others.length > 0 ? word("about.more", { name, count: others.length }) : name;
}

export function namesOfCovered(
  comment: Comment,
  { calloutsByPage }: Pick<State, "calloutsByPage">,
): string {
  const callouts = [...calloutsByPage.values()].flatMap((one) => one.callouts);
  const [first, ...others] = calloutsIn(comment).flatMap(
    (id) => callouts.find((one) => one.id === id) ?? [],
  );
  if (!first) {
    return "";
  }
  const name = word("about.answers", { name: shortened(readCallout(first).text) });
  return others.length > 0 ? word("about.more", { name, count: others.length }) : name;
}
