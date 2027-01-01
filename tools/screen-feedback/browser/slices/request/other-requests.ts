import { make, say } from "@melodic-software/design-system";

import type { RequestNow } from "#core/request-now.ts";

import { quietKey } from "../../keys.ts";
import { word } from "../../strings.ts";

const nameOf = ({ agent }: RequestNow): string => agent ?? word("request.someAgent");

/** Says who asks, and leads to what other agents ask. With one request it is not there. */
export function otherRequests(turnTo: (request: string) => void) {
  let next: RequestNow | undefined;
  const who = make("p", { class: "request-who" });
  const key = quietKey({ words: word("request.other"), help: "" }, () => {
    if (next) {
      turnTo(next.request.id);
    }
  });
  const node = make("div", { class: "request-others", hidden: true }, who, key);
  return {
    node,
    show(open: readonly RequestNow[], shown: RequestNow): void {
      const others = open.filter((one) => one !== shown);
      const after = open.slice(open.indexOf(shown) + 1);
      const waiting = others.filter(({ isFinished }) => !isFinished);
      next = [...after, ...others].find((one) => waiting.includes(one)) ?? after[0] ?? others[0];
      node.hidden = next === undefined;
      const count = waiting.length;
      const more = count === 1 ? word("request.oneWaits") : word("request.moreWait", { count });
      const asks = word("request.asks", { agent: nameOf(shown) });
      say(who, count === 0 ? asks : `${asks} ${more}`);
      key.title = next ? word("request.otherHelp", { agent: nameOf(next) }) : "";
    },
  };
}
