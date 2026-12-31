import { attachmentsOf } from "./files.ts";
import type { Answer, Comment, Reply } from "./generated/feedback-log.ts";
import { newestOf } from "./log.ts";
import type { KnownComment } from "./query.ts";
import { rewordingsOf } from "./rewording.ts";
import { wordsOf } from "./words.ts";

const groupNames = ["now", "next", "waiting", "question", "not-sent", "finished"] as const;
export type GroupName = (typeof groupNames)[number];

const groupOf: Readonly<Record<KnownComment["status"], GroupName>> = {
  "in-progress": "now",
  read: "next",
  sent: "waiting",
  question: "question",
  unsent: "not-sent",
  done: "finished",
  declined: "finished",
  withdrawn: "finished",
};

const filters = {
  question: ({ status }) => status === "question",
  open: ({ status }) => groupOf[status] !== "finished",
  done: ({ status }) => groupOf[status] === "finished",
  all: () => true,
} satisfies Readonly<Record<string, (one: KnownComment) => boolean>>;
export type FilterName = keyof typeof filters;
export type Counts = Readonly<Record<FilterName, number>>;

const countsOf = (all: readonly KnownComment[]): Counts =>
  Object.fromEntries(
    Object.entries(filters).map(([name, fits]) => [name, all.filter(fits).length]),
  ) as Counts;

const withoutCase = (text: string): string => text.toLowerCase().toUpperCase();

const itemsOf = ({ thread, unsent }: KnownComment): (Answer | Comment | Reply)[] => [
  ...(thread?.messages.map(({ item }) => item) ?? []),
  ...unsent,
];
const textsIn = (item: Answer | Comment | Reply): string[] => [
  wordsOf(item),
  ...(item.motivation === "commenting"
    ? rewordingsOf(item).flatMap(({ from, to }) => [from, to])
    : []),
  ...attachmentsOf(item).flatMap(({ "sf:name": name }) => name ?? []),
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
  newestOf(thread?.messages.flatMap(({ by, order }) => (by === "person" ? [order] : [])) ?? []);
const latestOf = ({ thread, unsent }: KnownComment): string =>
  newestOf([
    ...(thread?.messages.map(({ by, item, order }) => (by === "person" ? order : item.created)) ??
      []),
    ...unsent.map(({ created, modified }) => modified ?? created),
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

function groupsForAgent(comments: readonly KnownComment[]): CommentGroup[] {
  const byGroup = Map.groupBy(comments, ({ status }) => groupOf[status]);
  return groupNames.flatMap((name) => {
    const inGroup = byGroup.get(name);
    return inGroup ? [{ name, comments: inOrderSent(inGroup) }] : [];
  });
}

const sortedBy = {
  number: (comments) => [
    { comments: comments.toSorted((one, other) => one.number - other.number) },
  ],
  newest: (comments) => [
    { comments: comments.toSorted((one, other) => latestOf(other).localeCompare(latestOf(one))) },
  ],
  agent: groupsForAgent,
} satisfies Readonly<Record<string, (comments: readonly KnownComment[]) => CommentGroup[]>>;
export type SortingName = keyof typeof sortedBy;

export interface Wanted {
  readonly filter: FilterName;
  readonly search: string;
  readonly sorting: SortingName;
}
export interface CommentList {
  readonly counts: Counts;
  readonly groups: readonly CommentGroup[];
}
export function commentList(
  all: readonly KnownComment[],
  nameOf: NameOf,
  { filter, search, sorting }: Wanted,
): CommentList {
  const found = all.filter(filters[filter]).filter(finderOf(search, nameOf));
  return { counts: countsOf(all), groups: sortedBy[sorting](found) };
}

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
