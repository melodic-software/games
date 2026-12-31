import { make, say } from "@melodic-software/design-system";

import type { Reply } from "#core/generated/feedback-log.ts";
import type { RequestThread } from "#core/log.ts";
import { wordsOf } from "#core/words.ts";

import { quietKey } from "../../keys.ts";
import type { Desk } from "../../slice.ts";
import { word } from "../../strings.ts";

type Messages = RequestThread["messages"];

const row = (name: string, words: string, ...keys: HTMLElement[]): HTMLElement =>
  make("li", {}, make("span", {}, make("b", {}, name), words), ...keys);

const sentRow = (message: Messages[number]): HTMLElement[] => {
  if (message.by === "agent") {
    return [row(word("thread.agent"), wordsOf(message.item))];
  }
  return "body" in message.item ? [row(word("request.asked"), wordsOf(message.item))] : [];
};

export function conversation({ drafts }: Pick<Desk, "drafts">) {
  const list = make("ul", { class: "said" });
  const newest = make("p", { class: "answer", role: "status", hidden: true });
  const unsentRow = (item: Reply): HTMLElement =>
    row(
      word("status.unsent"),
      wordsOf(item),
      quietKey({ words: word("request.change"), help: word("request.reopenHelp") }, () =>
        drafts.begin({ item }),
      ),
    );
  return {
    list,
    newest,
    show(messages: Messages, unsent: readonly Reply[]): void {
      list.replaceChildren(...messages.flatMap(sentRow), ...unsent.map(unsentRow));
      list.hidden = list.childElementCount === 0;
      const last = messages.at(-1);
      say(newest, last?.by === "agent" ? wordsOf(last.item) : "");
      newest.hidden = newest.textContent === "";
    },
  };
}
