import { make, quietKey } from "@melodic-software/design-system";

import type { PlaceState } from "#core/contracts.ts";
import { attachmentsOf, type NoPicture, snapshotsOf } from "#core/files.ts";
import type { Comment, Reply } from "#core/generated/feedback-log.ts";
import type { Status, Thread } from "#core/log.ts";
import type { KnownComment } from "#core/query.ts";
import { wordsOf } from "#core/words.ts";

import { nameOfMark } from "../../name-of-mark.ts";
import type { Drafts, PanelSlice, View } from "../../slice.ts";
import { iconOfComment } from "../../state-icons.ts";
import { word } from "../../strings.ts";
import { isHere } from "../../surface/describe.ts";

interface Row {
  readonly id: string;
  readonly otherPage?: string;
  readonly number: number;
  readonly name: string;
  readonly words: string;
  readonly status: Status | "unsent" | "waiting";
  readonly answer?: string;
  readonly targetToShow?: string;
  readonly trouble?: "gone" | "unsure";
  readonly lacks: readonly string[];
}

export const thread: PanelSlice = ({ openThread, session, drafts, isAnswered }) => {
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
    const isStep = newest?.["sf:status"] === "in-progress";
    if (about && !isStep && answers !== undefined && all.length > answers) {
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
      const rows = rowsOf(view, drafts).map((row) =>
        isAnswered ? row : { ...row, status: statusWithoutAnswers(row.status) },
      );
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

function statusWithoutAnswers(status: Row["status"]): Row["status"] {
  if (status === "sent") {
    return "waiting";
  }
  return status === "read" ? "sent" : status;
}

const aboutTrouble = {
  gone: () => word("thread.placeGone"),
  unsure: () => word("thread.placeUnsure"),
};
const draw = (
  { number, name, words, status, answer, targetToShow, trouble, lacks }: Row,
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
          [word(`status.${status}`), ...(trouble ? [aboutTrouble[trouble]()] : []), ...lacks].join(
            " · ",
          ),
        ),
      ),
    ),
    targetToShow === undefined
      ? undefined
      : quietKey({ words: "", icon: "spot", name: word("thread.showPlace") }, () =>
          goTo(targetToShow),
        ),
  );

const rowsOf = ({ comments, places }: View, { latest }: Pick<Drafts, "latest">): Row[] =>
  [...comments.values()]
    .filter(({ hasLeft }) => !hasLeft)
    .toSorted((one, other) => Number(isHere(other.page)) - Number(isHere(one.page)))
    .map((known): Row => {
      const { number, page, comment, status, thread: sent } = known;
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
        words:
          wordsOf(comment) ||
          attachmentsOf(comment)
            .map(({ "sf:name": name }) => name)
            .join(", "),
        status,
        ...(answer && { answer }),
        ...(toShow !== undefined && { targetToShow: toShow }),
        ...(unsure !== undefined && { trouble: "unsure" }),
        ...(isGone && { trouble: "gone" }),
        lacks: lacking(saidByPerson(known).map(latest)),
      };
    });

const saidByPerson = ({ comment, thread: sent, unsent }: KnownComment): (Comment | Reply)[] => [
  comment,
  ...(sent?.messages.flatMap((one) =>
    one.by === "person" && one.item.motivation === "replying" ? [one.item] : [],
  ) ?? []),
  ...(unsent?.motivation === "replying" ? [unsent] : []),
];
function lacking(items: readonly (Comment | Reply)[]): string[] {
  const missing = [...new Set(items.flatMap((one) => one["sf:missing"] ?? []))];
  const [why] = items.flatMap(snapshotsOf).flatMap((one) => one["sf:noPicture"] ?? []);
  return [
    ...(missing.length > 0 ? [word("thread.missing", { names: missing.join(", ") })] : []),
    ...(why ? [word(`picture.none.${isLate(why) ? "late" : why}`)] : []),
  ];
}
const isLate = (why: NoPicture): why is Extract<NoPicture, `late-${string}`> =>
  why.startsWith("late-");
const nameOfPage = (page: string): string =>
  page.startsWith(`${location.origin}/`) ? page.slice(location.origin.length) : page;

function lastAnswer({ messages }: Thread): string | undefined {
  const last = messages.findLast(({ by }) => by === "agent");
  return last && wordsOf(last.item);
}
