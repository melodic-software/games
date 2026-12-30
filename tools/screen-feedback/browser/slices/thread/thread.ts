import { make } from "@melodic-software/design-system";

import type { Comment, Reply } from "#core/generated/feedback-log.ts";
import { type Status, statusOf, type Thread } from "#core/log.ts";
import { threadsThatLeft } from "#core/query.ts";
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

  function tellNews({ facts, state, numberedComments }: View): void {
    const all = facts.filter((fact) => fact.type === "answered");
    const newest = all.at(-1)?.answer;
    if (
      newest &&
      answers !== undefined &&
      all.length > answers &&
      state.threads.has(newest.target[0])
    ) {
      const number = numberedComments.indexOf(newest.target[0]) + 1;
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

function rowsOf({ unsent, state, numberedComments }: View): Row[] {
  const left = new Set(threadsThatLeft(state).map(({ comment }) => comment.id));
  const about = (item: Comment | Reply): string =>
    item.motivation === "commenting" ? item.id : item.target[0];
  const row = (comment: Comment, words: string, status: Row["status"], answer?: string): Row => ({
    id: comment.id,
    number: numberedComments.indexOf(comment.id) + 1,
    name: nameOfMark(comment),
    words,
    status,
    ...(answer && { answer }),
  });
  const started = new Set(unsent.map(about));
  const sent = [...state.threads.values()]
    .filter(({ comment }) => !left.has(comment.id) || started.has(comment.id))
    .map((one) =>
      row(
        one.comment,
        wordsOf(one.comment),
        started.has(one.comment.id) ? "unsent" : statusOf(one),
        lastAnswer(one),
      ),
    );
  const fresh = unsent.flatMap((item) =>
    item.motivation === "commenting" && !state.threads.has(item.id)
      ? [row(item, wordsOf(item), "unsent")]
      : [],
  );
  return [...sent, ...fresh].toSorted((one, other) => one.number - other.number);
}

function lastAnswer({ messages }: Thread): string | undefined {
  const last = messages.findLast(({ by }) => by === "agent");
  return last && wordsOf(last.item);
}
