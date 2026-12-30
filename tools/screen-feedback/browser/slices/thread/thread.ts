import { make } from "@melodic-software/design-system";

import type { Status, Thread } from "#core/log.ts";
import { wordsOf } from "#core/words.ts";

import { nameOfMark } from "../../name-of-mark.ts";
import type { PanelSlice, View } from "../../slice.ts";
import { word } from "../../strings.ts";

interface Row {
  readonly id: string;
  readonly number: number;
  readonly name: string;
  readonly words: string;
  readonly status: Status | "unsent";
  readonly answer?: string;
}

/** Every comment that still matters, with what the agent said last. */
export const thread: PanelSlice = ({ openThread }) => {
  const list = make("ul", {
    class: "threads",
    "aria-label": word("thread.list"),
  });
  const news = make("p", { class: "unseen", role: "status" });
  const node = make("div", { class: "thread-list" }, list, news);
  let shown = "";
  let answers: number | undefined;

  function tellNews({ facts, comments }: View): void {
    const all = facts.filter((fact) => fact.type === "answered");
    const newest = all.at(-1)?.answer;
    const about = newest && comments.get(newest.target[0]);
    if (about && answers !== undefined && all.length > answers) {
      const { number } = about;
      const words = wordsOf(newest) || word(`status.${newest["sf:status"]}`);
      news.textContent = word("thread.answered", { number, words });
    }
    answers = all.length;
  }

  return {
    node,
    place: "body",
    show(view) {
      const rows = rowsOf(view);
      const next = JSON.stringify(rows);
      node.hidden = rows.length === 0;
      if (next !== shown) {
        shown = next;
        list.replaceChildren(...rows.map((row) => draw(row, () => openThread(row.id))));
      }
      tellNews(view);
    },
  };
};

const draw = ({ number, name, words, status, answer }: Row, open: () => void): HTMLElement =>
  make(
    "li",
    {},
    make(
      "button",
      { type: "button", class: "thread", onclick: open },
      make("b", { class: `number ${status}` }, String(number)),
      make(
        "span",
        { class: "thread-says" },
        make("span", { class: "words" }, make("strong", {}, name), ` ${words}`),
        answer ? make("span", { class: "answer" }, answer) : undefined,
        make("span", { class: "status" }, word(`status.${status}`)),
      ),
    ),
  );

const rowsOf = ({ comments }: View): Row[] =>
  [...comments.values()]
    .filter(({ hasLeft }) => !hasLeft)
    .map(({ number, comment, status, thread: sent }): Row => {
      const answer = sent && lastAnswer(sent);
      return {
        id: comment.id,
        number,
        name: nameOfMark(comment),
        words: wordsOf(comment),
        status,
        ...(answer && { answer }),
      };
    });

function lastAnswer({ messages }: Thread): string | undefined {
  const last = messages.findLast(({ by }) => by === "agent");
  return last && wordsOf(last.item);
}
