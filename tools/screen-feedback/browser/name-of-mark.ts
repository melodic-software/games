import { originOf } from "../core/compose.ts";
import type { Comment } from "../core/generated/feedback-log.ts";
import { ownKindOf } from "../core/own-targets.ts";
import { readSelectors } from "../core/selectors.ts";
import { kindOf } from "../core/shapes.ts";
import { word } from "./strings.ts";

const mostLetters = 40;

function shortened(text: string): string {
  return text.length > mostLetters ? `${text.slice(0, mostLetters).trimEnd()}…` : text;
}
// Why: the sign before an id says something to an agent, not to a person.
const lastStep = (path: string): string =>
  path
    .split(/[ >]+/)
    .at(-1)
    ?.replace(/^#|:nth-of-type\(\d+\)/g, "") ?? "";

/** What a comment is about, as the person would call it. */
export function nameOfMark(comment: Comment): string {
  const [target, ...others] = comment.target;
  const { path, quote, name: said, shape } = readSelectors(target.selector);
  if (target.selector === undefined) {
    return word("about.page");
  }
  const thing = shortened(
    quote?.exact ?? /"([^"]*)"/.exec(said ?? "")?.[1] ?? lastStep(path ?? ""),
  );
  const kind = originOf(comment, target)
    ? "arrow"
    : (ownKindOf(target) ?? (shape && kindOf(shape)));
  const name = kind ? word(`about.${kind}`, { name: thing }) : thing;
  return others.length > 0 ? word("about.more", { name, count: others.length }) : name;
}
