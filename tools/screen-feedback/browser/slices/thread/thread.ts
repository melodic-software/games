import { make, quietKey } from "@melodic-software/design-system";

import type { PlaceState } from "#core/contracts.ts";
import { newestOf, type Status, type Thread } from "#core/log.ts";
import { wordsOf } from "#core/words.ts";

import { nameOfMark } from "../../name-of-mark.ts";
import type { PanelSlice, View } from "../../slice.ts";
import { iconOfComment } from "../../state-icons.ts";
import { word } from "../../strings.ts";
import { isHere } from "../../surface/describe.ts";

interface Row {
  readonly id: string;
  readonly otherPage?: string;
  readonly number: number;
  readonly name: string;
  readonly words: string;
  readonly status: Status | "unsent";
  readonly answer?: string;
  readonly targetToShow?: string;
  readonly trouble?: "gone" | "unsure";
}

/** Every comment that still matters, with what the agent said last. */
export const thread: PanelSlice = ({ openThread, session }) => {
  const list = make("ul", {
    class: "threads",
    "aria-label": word("thread.list"),
  });
  const news = make("p", { class: "unseen", role: "status" });
  const node = make("div", { class: "thread-list" }, list, news);
  let shown = "";
  let heard: string | undefined;

  function tellNews({ facts, comments }: View): void {
    const newest = facts.findLast((fact) => fact.type === "answered")?.answer;
    const about = newest && comments.get(newest.target[0]);
    // Why: the head of the panel says each step already.
    const isStep = newest?.["sf:status"] === "working";
    // Why: a log that is read in again, after the history was cleared, brings no news.
    if (about && !isStep && heard !== undefined && newest.created > heard) {
      const { number } = about;
      const words = wordsOf(newest) || word(`status.${newest["sf:status"]}`);
      news.textContent = word("thread.answered", { number, words });
    }
    heard = newestOf([heard ?? "", newest?.created ?? ""]);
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
        list.replaceChildren(
          ...[...Map.groupBy(rows, ({ otherPage }) => otherPage)].flatMap(([other, onIt]) => [
            ...(other ? [make("li", { class: "page" }, other)] : []),
            ...onIt.map((row) => draw(row, () => openThread(row.id), session.goTo)),
          ]),
        );
      }
      tellNews(view);
    },
  };
};

const aboutTrouble = {
  gone: () => word("thread.placeGone"),
  unsure: () => word("thread.placeUnsure"),
};
const draw = (
  { number, name, words, status, answer, targetToShow, trouble }: Row,
  open: () => void,
  goTo: (target: string) => void,
): HTMLElement =>
  make(
    "li",
    { class: "thread-row" },
    make(
      "button",
      { type: "button", class: "thread", onclick: open },
      make("b", { class: `number ${status}` }, String(number)),
      make(
        "span",
        { class: "thread-says" },
        make("span", { class: "words" }, make("strong", {}, name), ` ${words}`),
        answer ? make("span", { class: "answer" }, answer) : undefined,
        make(
          "span",
          { class: "status" },
          iconOfComment(status),
          [word(`status.${status}`), ...(trouble ? [aboutTrouble[trouble]()] : [])].join(" · "),
        ),
      ),
    ),
    targetToShow === undefined
      ? undefined
      : quietKey({ words: "", icon: "spot", name: word("thread.showPlace") }, () =>
          goTo(targetToShow),
        ),
  );

const rowsOf = ({ comments, places }: View): Row[] =>
  [...comments.values()]
    .filter(({ hasLeft }) => !hasLeft)
    .toSorted((one, other) => Number(isHere(other.page)) - Number(isHere(one.page)))
    .map(({ number, page, comment, status, thread: sent }): Row => {
      const answer = sent && lastAnswer(sent);
      const targetThatIs = (state: PlaceState): string | undefined =>
        comment.target.find(({ id }) => places[id] === state)?.id;
      const unsure = targetThatIs("unsure");
      const toShow = unsure ?? targetThatIs("hidden");
      const isGone = toShow === undefined && targetThatIs("gone") !== undefined;
      return {
        id: comment.id,
        ...(!isHere(page) && { otherPage: nameOfPage(page) }),
        number,
        name: nameOfMark(comment),
        words: wordsOf(comment),
        status,
        ...(answer && { answer }),
        ...(toShow !== undefined && { targetToShow: toShow }),
        ...(unsure !== undefined && { trouble: "unsure" }),
        ...(isGone && { trouble: "gone" }),
      };
    });

const nameOfPage = (page: string): string =>
  page.startsWith(`${location.origin}/`) ? page.slice(location.origin.length) : page;

function lastAnswer({ messages }: Thread): string | undefined {
  const last = messages.findLast(({ by }) => by === "agent");
  return last && wordsOf(last.item);
}
