import { make, say } from "@melodic-software/design-system";

import type { RequestNow } from "#core/request-now.ts";

import { quietButton } from "../../keys.ts";
import { word } from "../../strings.ts";

const nameOf = ({ agent }: RequestNow): string => agent ?? word("request.someAgent");

function whoAsks(shown: RequestNow, waiting: number): string {
  const asks = word("request.asks", { agent: nameOf(shown) });
  if (waiting === 0) {
    return asks;
  }
  const more =
    waiting === 1 ? word("request.oneWaits") : word("request.moreWait", { count: waiting });
  return `${asks} ${more}`;
}
const whoWaits = (next: RequestNow, others: number): string =>
  others === 0
    ? word("request.hasQuestion", { agent: nameOf(next) })
    : word("request.haveQuestions", { agent: nameOf(next), count: others });

/** Says who asks, or after sending who still waits, and leads to the question of another agent. */
export function otherRequests(turnTo: (request: string) => void) {
  let next: RequestNow | undefined;
  const who = make("p", { class: "request-who" });
  const label = make("span", {});
  const key = quietButton({ words: "", help: "" }, () => {
    if (next) {
      turnTo(next.request.id);
    }
  });
  key.replaceChildren(label);
  const node = make("div", { class: "request-others", hidden: true }, who, key);
  return {
    node,
    show(open: readonly RequestNow[], shown: RequestNow, isSent: boolean): void {
      const at = open.indexOf(shown);
      const others = [...open.slice(at + 1), ...open.slice(0, at)];
      const waiting = others.filter(({ isFinished }) => !isFinished);
      next = waiting[0] ?? (isSent ? undefined : others[0]);
      node.hidden = next === undefined;
      if (next) {
        say(who, isSent ? whoWaits(next, waiting.length - 1) : whoAsks(shown, waiting.length));
        say(label, word(isSent ? "request.showWaiting" : "request.other"));
        key.title = word("request.otherHelp", { agent: nameOf(next) });
      }
    },
  };
}
