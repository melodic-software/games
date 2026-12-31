import { type IconName, icon, make, say } from "@melodic-software/design-system";

import { countsOf, groupsOf, type Wanted } from "#core/comment-list.ts";
import type { PlaceState } from "#core/contracts.ts";
import { attachmentsOf, type NoScreenshot, snapshotsOf } from "#core/files.ts";
import type { Comment, Reply } from "#core/generated/feedback-log.ts";
import { newestOf, type Status, type Thread, threadIdOf } from "#core/log.ts";
import type { KnownComment } from "#core/query.ts";
import { textOf } from "#core/text.ts";

import { cap, quietKey } from "../../keys.ts";
import { nameOfMark, nameOfPage } from "../../name-of-mark.ts";
import { saidIn } from "../../said-in.ts";
import type { Drafts, PanelSlice, View } from "../../slice.ts";
import { hidden, iconOfComment, seen } from "../../state-icons.ts";
import { word } from "../../strings.ts";
import { isHere } from "../../surface/describe.ts";
import { openFind } from "./find.ts";

interface Row {
  readonly id: string;
  readonly number: number;
  readonly name: string;
  readonly text: string;
  readonly status: Status | "unsent" | "waiting";
  readonly reply?: string;
  readonly targetToShow?: string;
  readonly mark?: "shown" | "hidden";
  readonly trouble?: "gone" | "unsure";
  readonly lacks: readonly string[];
  readonly messages: number;
  readonly files: number;
  readonly isOpened: boolean;
}
interface Section {
  readonly page?: string;
  readonly group?: string;
  readonly rows: readonly Row[];
}

export const thread: PanelSlice<"goTo" | "hide"> = ({
  openThread,
  listed,
  session,
  drafts,
  hasReplies,
}) => {
  let hiddenComments: readonly string[] = [];
  const list = make("ul", { class: "threads", "aria-label": word("thread.list") });
  const news = make("p", { class: "unseen", role: "status" });
  const none = make("p", { class: "none", hidden: true });
  const find = openFind({ hasReplies }, () => last && show(last));
  const node = make("div", { class: "thread-list" }, find.node, list, none, news);
  let last: View | undefined;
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

  const drawRow = (row: Row): HTMLElement =>
    draw(hasReplies ? row : { ...row, status: statusWithoutAnswers(row.status) }, {
      open: () => openThread(row.id),
      goTo: session.goTo,
      toggleMark: () => toggleMark(row),
    });
  function show(view: View): void {
    last = view;
    ({ hiddenComments } = view);
    const known = [...view.comments.values()].filter(({ hasLeft }) => !hasLeft);
    const wanted = find.wanted();
    const sections = sectionsOf(known, wanted, rowOf(view, drafts));
    listed(sections.flatMap(({ rows }) => rows.flatMap(({ id }) => view.comments.get(id) ?? [])));
    node.hidden = known.length === 0;
    none.hidden = sections.length > 0;
    say(none, word(wanted.search.trim() === "" ? `find.${wanted.filter}None` : "find.none"));
    find.show(countsOf(known));
    const next = JSON.stringify(sections);
    if (next !== shown) {
      shown = next;
      list.replaceChildren(
        ...sections.flatMap(({ page, group, rows }) => [
          ...(page ? [make("li", { class: "page" }, page)] : []),
          ...(group ? [make("li", { class: "page" }, make("h3", {}, group))] : []),
          ...rows.map(drawRow),
        ]),
      );
    }
  }
  return {
    node,
    place: "body",
    show(view) {
      show(view);
      tellNews(view);
    },
  };
};

const sectionsOf = (
  known: readonly KnownComment[],
  wanted: Wanted,
  rowOfComment: (known: KnownComment) => Row,
): Section[] =>
  [...Map.groupBy(known, ({ page }) => (isHere(page) ? undefined : nameOfPage(page)))]
    .toSorted(([one], [other]) => Number(one !== undefined) - Number(other !== undefined))
    .flatMap(([page, onPage]) =>
      groupsOf(onPage, nameOfMark, wanted)
        .filter(({ comments }) => comments.length > 0)
        .map(
          ({ name, comments }, at): Section => ({
            ...(page !== undefined && at === 0 && { page }),
            ...(name && { group: word(`find.group.${name}`) }),
            rows: comments.map(rowOfComment),
          }),
        ),
    );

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
const amount = (picture: IconName, count: number, title: string): HTMLElement =>
  make("span", { class: "amount", title }, icon(picture), String(count));
const draw = (row: Row, acts: Acts): HTMLElement => {
  const { number, name, text, status, reply, trouble, lacks, messages, files, isOpened } = row;
  return make(
    "li",
    { class: "thread-row" },
    make(
      "button",
      {
        type: "button",
        class: "thread",
        title: word("thread.openHelp"),
        "aria-current": isOpened ? "true" : undefined,
        onclick: acts.open,
      },
      make("b", { class: `number ${status}` }, String(number)),
      make(
        "span",
        { class: "thread-says" },
        make("span", { class: "words" }, make("strong", {}, name), ` ${text}`),
        reply
          ? make("span", { class: "answer" }, make("span", { class: "excerpt" }, reply))
          : undefined,
        make(
          "span",
          { class: "status" },
          iconOfComment(status),
          [word(`status.${status}`), ...(trouble ? [aboutTrouble[trouble]()] : []), ...lacks].join(
            " · ",
          ),
          messages > 1 ? amount("comment", messages, word("thread.messages")) : undefined,
          files > 0 ? amount("clip", files, word("thread.files")) : undefined,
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

const rowOf =
  (
    { places, hiddenComments, settings }: View,
    { latest, now }: Pick<Drafts, "latest" | "now">,
  ): ((known: KnownComment) => Row) =>
  (known) => {
    const { number, comment, status, thread: sent, unsent } = known;
    const opened = now()?.item;
    const items = [...(sent?.messages.map(({ item }) => item) ?? []), ...unsent];
    const reply = sent && lastAnswer(sent);
    const targetThatIs = (state: PlaceState): string | undefined =>
      comment.target.find(({ id }) => places[id] === state)?.id;
    const unsure = targetThatIs("unsure");
    const toShow = unsure ?? targetThatIs("hidden");
    const isHidden = hiddenComments.includes(comment.id);
    const canHide = settings.now.marks !== "none" && targetThatIs("shown") !== undefined;
    const isGone = toShow === undefined && targetThatIs("gone") !== undefined;
    return {
      id: comment.id,
      number,
      name: nameOfMark(comment),
      text:
        saidIn(comment) ||
        attachmentsOf(comment)
          .map(({ label }) => label)
          .join(", "),
      status,
      ...(reply && { reply }),
      ...(toShow !== undefined && { targetToShow: toShow }),
      ...(canHide && { mark: isHidden ? "hidden" : "shown" }),
      ...(unsure !== undefined && { trouble: "unsure" }),
      ...(isGone && { trouble: "gone" }),
      lacks: lacking(saidByPerson(known).map(latest), unsent),
      messages: items.length,
      files: items.flatMap(attachmentsOf).length,
      isOpened: opened !== undefined && threadIdOf(opened) === comment.id,
    };
  };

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
