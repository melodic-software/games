import { make } from "@melodic-software/design-system";

import type { PlaceState } from "#core/contracts.ts";
import { attachmentsOf, type NoScreenshot, snapshotsOf } from "#core/files.ts";
import type { Comment, Reply } from "#core/generated/feedback-log.ts";
import { newestOf, type Status, type Thread } from "#core/log.ts";
import type { KnownComment } from "#core/query.ts";
import { textOf } from "#core/text.ts";

import { cap, quietKey } from "../../keys.ts";
import { nameOfMark, nameOfPage } from "../../name-of-mark.ts";
import { saidIn } from "../../said-in.ts";
import type { Drafts, PanelSlice, View } from "../../slice.ts";
import { hidden, iconOfComment, seen } from "../../state-icons.ts";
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
  readonly mark?: "shown" | "hidden";
  readonly trouble?: "gone" | "unsure";
  readonly lacks: readonly string[];
}

export const thread: PanelSlice<"goTo" | "hide"> = ({
  openThread,
  session,
  drafts,
  hasReplies: isAnswered,
}) => {
  let hiddenComments: readonly string[] = [];
  const list = make("ul", { class: "threads", "aria-label": word("thread.list") });
  const news = make("p", { class: "unseen", role: "status" });
  const node = make("div", { class: "thread-list" }, list, news);
  let shown = "";
  let heard: string | undefined;

  function toggleMark({ id }: Row): void {
    const others = hiddenComments.filter((one) => one !== id);
    session.hide(others.length < hiddenComments.length ? others : [...others, id]);
  }
  function tellNews({ events, comments }: View): void {
    const newest = events.findLast((event) => event.type === "replied")?.reply;
    const about = newest && comments.get(newest.target[0]);
    const isStep = newest?.["sf:status"] === "in-progress";
    if (about && !isStep && heard !== undefined && newest.created > heard) {
      const { number } = about;
      const words = textOf(newest) || word(`status.${newest["sf:status"]}`);
      news.textContent = word("thread.answered", { number, words });
    }
    heard = newestOf([heard ?? "", newest?.created ?? ""]);
  }

  return {
    node,
    place: "body",
    show(view) {
      ({ hiddenComments } = view);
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
            ...onIt.map((row) =>
              draw(row, {
                open: () => openThread(row.id),
                goTo: session.goTo,
                toggleMark: () => toggleMark(row),
              }),
            ),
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

const aboutTrouble = { gone: () => word("place.gone"), unsure: () => word("place.unsure") };
interface Acts {
  readonly open: () => void;
  readonly goTo: (target: string) => void;
  readonly toggleMark: () => void;
}
function keysBeside({ number, mark, targetToShow }: Row, { goTo, toggleMark }: Acts) {
  const isHidden = mark === "hidden";
  const name = word(isHidden ? "mark.show" : "mark.hide", { number });
  return make(
    "span",
    { class: "keys" },
    targetToShow === undefined
      ? undefined
      : quietKey({ words: "", icon: "spot", name: word("thread.showPlace") }, () =>
          goTo(targetToShow),
        ),
    mark && quietKey({ words: "", icon: isHidden ? hidden : seen, name }, toggleMark),
  );
}
const draw = (row: Row, acts: Acts): HTMLElement => {
  const { number, name, words, status, answer, trouble, lacks } = row;
  return make(
    "li",
    { class: "thread-row" },
    make(
      "button",
      { type: "button", class: "thread", onclick: acts.open },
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
    keysBeside(row, acts),
    status === "question"
      ? cap(
          {
            words: word("thread.answer"),
            name: word("thread.answerTo", { number }),
            class: "to-answer",
          },
          acts.open,
          "small",
        )
      : undefined,
  );
};

const rowsOf = (
  { comments, places, hiddenComments, settings }: View,
  { latest }: Pick<Drafts, "latest">,
): Row[] =>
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
      const isHidden = hiddenComments.includes(comment.id);
      const canHide = settings.now.marks !== "none" && targetThatIs("shown") !== undefined;
      const isGone = toShow === undefined && targetThatIs("gone") !== undefined;
      return {
        id: comment.id,
        ...(!isHere(page) && { otherPage: nameOfPage(page) }),
        number,
        name: nameOfMark(comment),
        words:
          saidIn(comment) ||
          attachmentsOf(comment)
            .map(({ label: name }) => name)
            .join(", "),
        status,
        ...(answer && { answer }),
        ...(toShow !== undefined && { targetToShow: toShow }),
        ...(canHide && { mark: isHidden ? "hidden" : "shown" }),
        ...(unsure !== undefined && { trouble: "unsure" }),
        ...(isGone && { trouble: "gone" }),
        lacks: lacking(saidByPerson(known).map(latest), known.unsent),
      };
    });

const saidByPerson = ({ comment, thread: sent, unsent }: KnownComment): (Comment | Reply)[] => [
  comment,
  ...(sent?.messages.flatMap((one) =>
    one.by === "user" && one.item.motivation === "replying" ? [one.item] : [],
  ) ?? []),
  ...unsent.filter(({ motivation }) => motivation === "replying"),
];
function lacking(items: readonly (Comment | Reply)[], unsent: KnownComment["unsent"]): string[] {
  const missing = [...new Set(items.flatMap((one) => one["sf:missingFiles"] ?? []))];
  const [why] = items.flatMap((item) => {
    const mayStillCome = unsent.some(({ id }) => id === item.id);
    return snapshotsOf(item)
      .flatMap((one) => one["sf:noScreenshot"] ?? [])
      .filter((one) => one !== "unfinished" || !mayStillCome);
  });
  return [
    ...(missing.length > 0 ? [word("thread.missing", { names: missing.join(", ") })] : []),
    ...(why ? [word(`picture.none.${isLate(why) ? "late" : why}`)] : []),
  ];
}
const isLate = (why: NoScreenshot): why is Extract<NoScreenshot, `late-${string}`> =>
  why.startsWith("late-");

function lastAnswer({ messages }: Thread): string | undefined {
  const last = messages.findLast(({ by }) => by === "agent");
  return last && textOf(last.item);
}
