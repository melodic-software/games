import { type IconName, icon, make, say } from "@melodic-software/design-system";

import { kindOf } from "#core/comment-kind.ts";
import { groupsOf, passes, type Wanted } from "#core/comment-list.ts";
import type { PlaceState } from "#core/contracts.ts";
import { attachmentsOf, type NoScreenshot, snapshotsOf } from "#core/files.ts";
import type { Comment, Reply } from "#core/generated/feedback-log.ts";
import { newestOf, threadIdOf } from "#core/log.ts";
import type { KnownComment } from "#core/query.ts";
import { textOf } from "#core/text.ts";
import { hasUnreadReply, isStep, timeOfLastReply } from "#core/unread-reply.ts";

import { quietKey } from "../../keys.ts";
import { nameOfMark, nameOfPage } from "../../name-of-mark.ts";
import { openRows } from "../../rows.ts";
import { saidIn } from "../../said-in.ts";
import { type ShownStatus, statusShown } from "../../shown-status.ts";
import type { Drafts, PanelSlice, View } from "../../slice.ts";
import { iconOfComment } from "../../state-icons.ts";
import { word } from "../../strings.ts";
import { isHere } from "../../surface/describe.ts";
import { openFind } from "./find.ts";

const styles = new URL("./thread.css", import.meta.url).href;

interface Row {
  readonly id: string;
  readonly number: number;
  readonly name: string;
  readonly text: string;
  readonly status: ShownStatus;
  readonly kind: string | undefined;
  readonly reply?: NewestReply;
  readonly targetToShow?: string;
  readonly trouble?: "gone" | "unsure";
  readonly lacks: readonly string[];
  readonly messages: number;
  readonly files: number;
  readonly isOpened: boolean;
  readonly isUnread: boolean;
}
interface NewestReply {
  readonly by: "agent" | "user";
  readonly words: string;
}
interface Section {
  readonly page?: string;
  readonly group?: string;
  readonly rows: readonly Row[];
}

const threadList: PanelSlice<"filter" | "sort" | "pass" | "markRead"> = ({
  screen,
  openThread,
  listed,
  session,
  drafts,
  hasAgent,
  hasReplies,
  hasReceiver,
}) => {
  screen.wear(styles);
  const list = make("ul", { class: "threads", "aria-label": word("thread.list") });
  const shownRows = openRows(list);
  const news = make("p", { class: "unseen", role: "status" });
  const none = make("p", { class: "none", hidden: true });
  let last: View | undefined;
  const find = openFind({
    changed: () => last && show(last),
    filter: session.filter,
    sort: session.sort,
    markAllRead() {
      const { comments, lastRead } = last ?? {};
      for (const one of comments?.values() ?? []) {
        if (lastRead && passes("unread", one, lastRead)) {
          void session.markRead(one.comment.id, timeOfLastReply(one)).catch(() => undefined);
        }
      }
    },
  });
  const node = make(
    "div",
    { class: "thread-list" },
    hasReplies ? find.filters : undefined,
    list,
    none,
    news,
  );
  let heard: string | undefined;

  function tellNews({ events, comments }: View): void {
    const newest = events.findLast((event) => event.type === "replied")?.reply;
    const about = newest && comments.get(newest.target[0]);
    if (about && !isStep(newest) && heard !== undefined && newest.created > heard) {
      const { number } = about;
      const words = textOf(newest) || word(`status.${newest["sf:status"]}`);
      news.textContent = word("thread.answered", { number, words });
    }
    heard = newestOf([heard ?? "", newest?.created ?? ""]);
  }

  const drawRow = (row: Row): HTMLElement =>
    draw(
      { ...row, status: statusShown(row.status, { hasAgent }) },
      {
        open: () => openThread(row.id),
        goTo: (target) => session.pass({ type: "go-to", target }),
        ...(!hasReceiver && {
          inPlaceOfStatus: last?.settings.commentKinds?.[row.kind ?? ""] ?? "",
        }),
      },
    );
  function show(view: View): void {
    last = view;
    const known = [...view.comments.values()];
    const opened = drafts.now()?.item;
    const wanted = find.wanted(view, opened && threadIdOf(opened));
    const sections = sectionsOf(known, wanted, rowOf(view, drafts));
    listed(sections.flatMap(({ rows }) => rows.flatMap(({ id }) => view.comments.get(id) ?? [])));
    node.hidden = known.length === 0;
    none.hidden = sections.length > 0;
    say(none, word(wanted.search.trim() === "" ? `find.${wanted.filter}None` : "find.none"));
    find.show(view, known);
    shownRows.show(
      sections.flatMap(({ page, group, rows }, at) => [
        ...(page ? [headOf(`page ${at}`, page)] : []),
        ...(group ? [headOf(`group ${at}`, make("h3", {}, group))] : []),
        ...rows.map((row) => ({ key: row.id, content: row, draw: () => drawRow(row) })),
      ]),
    );
  }
  return [
    { node: find.keys, place: "header", show: () => undefined },
    {
      node,
      place: "body",
      show(view) {
        show(view);
        tellNews(view);
      },
    },
  ];
};

const headOf = (key: string, words: string | HTMLElement) => ({
  key,
  content: typeof words === "string" ? words : words.textContent,
  draw: () => make("li", { class: "page" }, words),
});
export const thread: PanelSlice<"filter" | "sort" | "pass" | "markRead"> = Object.assign(
  threadList,
  { settings: ["controls.search"] as const },
);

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
            ...(name && { group: word(name === "resolved" ? "find.resolved" : `status.${name}`) }),
            rows: comments.map(rowOfComment),
          }),
        ),
    );

const aboutTrouble = { gone: () => word("place.gone"), unsure: () => word("place.unsure") };
interface Acts {
  readonly open: () => void;
  readonly goTo: (target: string) => void;
  readonly inPlaceOfStatus?: string;
}
const amount = (picture: IconName, count: number, title: string): HTMLElement =>
  make("span", { class: "amount", title }, icon(picture), String(count));
const drawReply = ({ by, words }: NewestReply): HTMLElement =>
  by === "agent"
    ? make("span", { class: "answer agent" }, make("span", { class: "excerpt" }, words))
    : make("span", { class: "excerpt" }, word("thread.ownReply", { words }));
const draw = (row: Row, acts: Acts): HTMLElement => {
  const { id, number, name, text, status, reply, trouble, lacks, messages, files } = row;
  const { targetToShow, isUnread, isOpened } = row;
  const { inPlaceOfStatus } = acts;
  return make(
    "li",
    { class: "thread-row" },
    make(
      "button",
      {
        type: "button",
        class: "thread",
        title: word("thread.openHelp"),
        "data-comment": id,
        "aria-current": isOpened ? "true" : undefined,
        onclick: acts.open,
      },
      make("b", { class: `number ${status}${isUnread ? " has-unread" : ""}` }, String(number)),
      isUnread ? make("span", { class: "unseen" }, word("thread.unread")) : undefined,
      make(
        "span",
        { class: "thread-says" },
        make("span", { class: "words" }, make("strong", {}, name), ` ${text}`),
        reply ? drawReply(reply) : undefined,
        make(
          "span",
          { class: "status" },
          inPlaceOfStatus === undefined ? iconOfComment(status) : undefined,
          [
            inPlaceOfStatus ?? word(`status.${status}`),
            ...(trouble ? [aboutTrouble[trouble]()] : []),
            ...lacks,
          ]
            .filter(Boolean)
            .join(" · "),
          messages > 1 ? amount("comment", messages, word("thread.messages")) : undefined,
          files > 0 ? amount("clip", files, word("thread.files")) : undefined,
        ),
      ),
    ),
    targetToShow === undefined
      ? undefined
      : quietKey({ words: "", icon: "spot", name: word("thread.showPlaceOf", { number }) }, () =>
          acts.goTo(targetToShow),
        ),
  );
};

const rowOf =
  (
    { places, lastRead }: View,
    { latest, now, isBeingSent }: Pick<Drafts, "latest" | "now" | "isBeingSent">,
  ): ((known: KnownComment) => Row) =>
  (known) => {
    const { number, comment, page, status, thread: sent, drafts } = known;
    const opened = now()?.item;
    const items = [...(sent?.messages.map(({ item }) => item) ?? []), ...drafts];
    const reply = newestReply(known);
    const targetThatIs = (state: PlaceState): string | undefined =>
      comment.target.find(({ id }) => places[id] === state)?.id;
    const unsure = targetThatIs("unsure");
    const toShow = unsure ?? targetThatIs("hidden") ?? targetThatIs("shown");
    const isGone = toShow === undefined && targetThatIs("gone") !== undefined;
    return {
      id: comment.id,
      number,
      name: nameOfMark(comment),
      text: shownOf(comment),
      status: drafts.some(({ id }) => isBeingSent(id)) ? "sending" : status,
      kind: kindOf(comment),
      ...(reply && { reply }),
      ...(toShow !== undefined && isHere(page) && { targetToShow: toShow }),
      ...(unsure !== undefined && { trouble: "unsure" }),
      ...(isGone && { trouble: "gone" }),
      lacks: lacking(saidByPerson(known).map(latest), drafts),
      messages: items.length,
      files: items.flatMap(attachmentsOf).length,
      isUnread: hasUnreadReply(known, lastRead),
      isOpened: opened !== undefined && threadIdOf(opened) === comment.id,
    };
  };

const saidByPerson = ({ comment, thread: sent, drafts }: KnownComment): (Comment | Reply)[] => [
  comment,
  ...(sent?.messages.flatMap((one) =>
    one.by === "user" && one.item.motivation === "replying" ? [one.item] : [],
  ) ?? []),
  ...drafts.filter(({ motivation }) => motivation === "replying"),
];
function lacking(items: readonly (Comment | Reply)[], drafts: KnownComment["drafts"]): string[] {
  const mayStillCome = ({ id }: Comment | Reply): boolean => drafts.some((one) => one.id === id);
  const missingIn = (some: readonly (Comment | Reply)[]): string =>
    [...new Set(some.flatMap((one) => one["sf:missingFiles"] ?? []))].join(", ");
  const missing = missingIn(items.filter((item) => !mayStillCome(item)));
  const notYet = missingIn(items.filter(mayStillCome));
  const [why] = items.flatMap((item) =>
    snapshotsOf(item)
      .flatMap((one) => one["sf:noScreenshot"] ?? [])
      .filter((one) => one !== "unfinished" || !mayStillCome(item)),
  );
  return [
    ...(missing ? [word("thread.missing", { names: missing })] : []),
    ...(notYet ? [word("thread.missingYet", { names: notYet })] : []),
    ...(why ? [word(`picture.none.${isLate(why) ? "late" : why}`)] : []),
  ];
}
const isLate = (why: NoScreenshot): why is Extract<NoScreenshot, `late-${string}`> =>
  why.startsWith("late-");

const shownOf = (item: Comment | Reply): string =>
  saidIn(item) ||
  attachmentsOf(item)
    .map(({ label }) => label)
    .join(", ");
function newestReply({ thread: sent, drafts }: KnownComment): NewestReply | undefined {
  const messages = sent?.messages ?? [];
  const ownReply = (item: Comment | Reply): NewestReply[] =>
    item.motivation === "replying" && item["sf:status"] !== "withdrawn"
      ? [{ by: "user", words: shownOf(item) }]
      : [];
  const newest = [
    ...messages.flatMap((one) =>
      one.by === "agent"
        ? [{ by: one.by, words: textOf(one.item) }]
        : ownReply(drafts.find(({ id }) => id === one.item.id) ?? one.item),
    ),
    ...drafts.filter(({ id }) => messages.every(({ item }) => item.id !== id)).flatMap(ownReply),
  ].at(-1);
  return newest?.words ? newest : undefined;
}
