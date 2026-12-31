import { isAround } from "../core/around.ts";
import { originOf } from "../core/compose.ts";
import type { Comment } from "../core/generated/feedback-log.ts";
import { readSelectors, type Selectors, thingsOf } from "../core/selectors.ts";
import { word } from "./strings.ts";

const mostLetters = 40;

function shortened(text: string): string {
  return text.length > mostLetters ? `${text.slice(0, mostLetters).trimEnd()}…` : text;
}
const lastStep = (path: string): string =>
  path
    .split(/[ >]+/)
    .at(-1)
    ?.replace(/^#|:nth-of-type\(\d+\)/g, "") ?? "";

function nameOfThing(selectors: Selectors): string {
  const { path = "", quote, name } = readSelectors(selectors);
  if (/^html(?: > body)?$/.test(path)) {
    return word("about.thePage");
  }
  return quote?.exact ?? /"([^"]*)"/.exec(name ?? "")?.[1] ?? lastStep(path);
}

export function nameOfMark(comment: Comment): string {
  const [target, ...others] = comment.target;
  const things = thingsOf(target);
  if (things.length === 0) {
    return word("about.page");
  }
  const { shape } = readSelectors(target.selector);
  const thing = shortened(things.map(nameOfThing).join(", "));
  const isWhole = things.length > 1 || (shape !== undefined && isAround(shape));
  const kind = originOf(comment, target) ? "arrow" : isWhole ? undefined : shape?.kind;
  const name = kind ? word(`about.${kind}`, { name: thing }) : thing;
  return others.length > 0 ? word("about.more", { name, count: others.length }) : name;
}
