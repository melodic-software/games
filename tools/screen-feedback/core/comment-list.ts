import { attachmentsOf } from "./files.ts";
import type { AgentReply, Comment, Reply } from "./generated/feedback-log.ts";
import { newestOf } from "./log.ts";
import type { KnownComment } from "./query.ts";
import type { LastRead } from "./stored.ts";
import { suggestedEditsOf } from "./suggested-edit.ts";
import { textOf } from "./text.ts";
import { hasUnreadReply } from "./unread-reply.ts";

const groupNames = ["in-progress", "read", "sent", "question", "draft", "resolved"] as const;
type GroupName = (typeof groupNames)[number];

const groupOf = (status: KnownComment["status"]): GroupName =>
  status === "done" || status === "declined" || status === "withdrawn" ? "resolved" : status;

const filters = {
  question: ({ status }) => status === "question",
  unread: hasUnreadReply,
  open: ({ status }) => groupOf(status) !== "resolved",
  resolved: ({ status }) => groupOf(status) === "resolved",
  all: () => true,
} satisfies Readonly<Record<string, (one: KnownComment, lastRead: LastRead) => boolean>>;
export type FilterName = keyof typeof filters;
export const filterAtStart: FilterName = "open";
export const passes = (filter: FilterName, one: KnownComment, lastRead: LastRead): boolean =>
  filters[filter](one, lastRead);

const withoutCase = (text: string): string => text.toLowerCase().toUpperCase();

const itemsOf = ({ thread, drafts }: KnownComment): (AgentReply | Comment | Reply)[] => [
  ...(thread?.messages.map(({ item }) => item) ?? []),
  ...drafts,
];
const textsIn = (item: AgentReply | Comment | Reply): string[] => [
  textOf(item),
  ...(item.motivation === "commenting"
    ? suggestedEditsOf(item).flatMap(({ from, to }) => [from, to])
    : []),
  ...attachmentsOf(item).flatMap(({ label }) => label ?? []),
];

type NameOf = (comment: Comment) => string;
function finderOf(search: string, nameOf: NameOf): (one: KnownComment) => boolean {
  const wanted = withoutCase(search.trim());
  return (one) =>
    [nameOf(one.comment), ...itemsOf(one).flatMap(textsIn)].some((text) =>
      withoutCase(text).includes(wanted),
    );
}

const wasSent = ({ thread }: KnownComment): boolean => thread !== undefined;
const lastSentOf = ({ thread }: KnownComment): string =>
  newestOf(thread?.messages.flatMap(({ by, order }) => (by === "user" ? [order] : [])) ?? []);
const latestOf = ({ thread, drafts }: KnownComment): string =>
  newestOf([
    ...(thread?.messages.map(({ by, item, order }) => (by === "user" ? order : item.created)) ??
      []),
    ...drafts.map(({ created, modified }) => modified ?? created),
  ]);

const inOrderSent = (comments: readonly KnownComment[]): KnownComment[] => [
  ...comments
    .filter(wasSent)
    .toSorted((one, other) => lastSentOf(one).localeCompare(lastSentOf(other))),
  ...comments.filter((one) => !wasSent(one)),
];

export interface CommentGroup {
  readonly name?: GroupName;
  readonly comments: readonly KnownComment[];
}

function groupsByStatus(comments: readonly KnownComment[]): CommentGroup[] {
  const byGroup = Map.groupBy(comments, ({ status }) => groupOf(status));
  return groupNames.flatMap((name) => {
    const inGroup = byGroup.get(name);
    return inGroup ? [{ name, comments: inOrderSent(inGroup) }] : [];
  });
}

const sortedBy = {
  number: (comments) => [
    { comments: comments.toSorted((one, other) => one.number - other.number) },
  ],
  lastUpdated: (comments) => [
    { comments: comments.toSorted((one, other) => latestOf(other).localeCompare(latestOf(one))) },
  ],
  status: groupsByStatus,
} satisfies Readonly<Record<string, (comments: readonly KnownComment[]) => CommentGroup[]>>;
export type SortingName = keyof typeof sortedBy;
export const sortingAtStart: SortingName = "number";

export interface Wanted {
  readonly filter: FilterName;
  readonly lastRead: LastRead;
  readonly opened?: string | undefined;
  readonly search: string;
  readonly sorting: SortingName;
}
export const groupsOf = (
  all: readonly KnownComment[],
  nameOf: NameOf,
  { filter, lastRead, opened, search, sorting }: Wanted,
): CommentGroup[] =>
  sortedBy[sorting](
    all
      .filter((one) => one.comment.id === opened || passes(filter, one, lastRead))
      .filter(finderOf(search, nameOf)),
  );

export interface Neighbors {
  readonly next: KnownComment | undefined;
  readonly previous: KnownComment | undefined;
}
export function neighborsOf(groups: readonly CommentGroup[], opened: string): Neighbors {
  const shown = groups.flatMap(({ comments }) => comments);
  const at = shown.findIndex(({ comment }) => comment.id === opened);
  const [before, after] = [shown.slice(0, Math.max(at, 0)), shown.slice(at + 1)];
  const others = [...after, ...before].filter(wasSent);
  return { next: others[0], previous: others.at(-1) };
}
