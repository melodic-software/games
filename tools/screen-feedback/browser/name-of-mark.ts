import { originOf } from "../core/compose.ts";
import type { Comment, Target } from "../core/generated/feedback-log.ts";
import { readSelectors } from "../core/selectors.ts";
import { kindOf } from "../core/shapes.ts";
import { word } from "./strings.ts";

const mostLetters = 40;

export function shortened(text: string): string {
  return text.length > mostLetters ? `${text.slice(0, mostLetters).trimEnd()}…` : text;
}
const lastStep = (path: string): string =>
  path
    .split(/[ >]+/)
    .at(-1)
    ?.replace(/^#|:nth-of-type\(\d+\)/g, "") ?? "";

export const nameOfPage = (page: string): string =>
  page.startsWith(`${location.origin}/`) ? page.slice(location.origin.length) : page;

export function nameOfThing(target: Pick<Target, "selector">, isArrow = false): string {
  const { path, quote, name: said, shape } = readSelectors(target.selector);
  if (path === undefined && !quote) {
    return word("about.page");
  }
  const thing = shortened(
    quote?.exact ?? /"([^"]*)"/.exec(said ?? "")?.[1] ?? lastStep(path ?? ""),
  );
  const kind = isArrow ? "arrow" : shape && kindOf(shape);
  return kind ? word(`about.${kind}`, { name: thing }) : thing;
}
export function nameOfMark(comment: Comment): string {
  const [target, ...others] = comment.target;
  const name = nameOfThing(target, originOf(comment, target) !== undefined);
  return others.length > 0 ? word("about.more", { name, count: others.length }) : name;
}
