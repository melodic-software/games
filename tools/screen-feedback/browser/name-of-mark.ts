import { readCallout } from "../core/callout.ts";
import { originOf } from "../core/compose.ts";
import type { Comment } from "../core/generated/feedback-log.ts";
import type { State } from "../core/log.ts";
import { calloutsIn, ownKindOf } from "../core/own-targets.ts";
import { readSelectors } from "../core/selectors.ts";
import { kindOf } from "../core/shapes.ts";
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

export function nameOfMark(comment: Comment): string {
  const [target, ...others] = comment.target;
  const { path, quote, name: said, shape } = readSelectors(target.selector);
  if (target.selector === undefined) {
    return word("about.page");
  }
  const own = ownKindOf(target);
  const exact = own === "callout" ? quote?.exact.split("\n", 1)[0] : quote?.exact;
  const thing = shortened(exact ?? /"([^"]*)"/.exec(said ?? "")?.[1] ?? lastStep(path ?? ""));
  const kind = originOf(comment, target) ? "arrow" : (own ?? (shape && kindOf(shape)));
  const name = kind ? word(`about.${kind}`, { name: thing }) : thing;
  return others.length > 0 ? word("about.more", { name, count: others.length }) : name;
}

export function namesOfAnswered(comment: Comment, { explained }: Pick<State, "explained">): string {
  const callouts = [...explained.values()].flatMap((one) => one.callouts);
  const [first, ...others] = calloutsIn(comment).flatMap(
    (id) => callouts.find((one) => one.id === id) ?? [],
  );
  if (!first) {
    return "";
  }
  const name = word("about.answers", { name: shortened(readCallout(first).words) });
  return others.length > 0 ? word("about.more", { name, count: others.length }) : name;
}
