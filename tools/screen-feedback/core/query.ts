import { hasBody, type Item, type Some } from "./annotation.ts";
import type { Comment, Reply } from "./generated/feedback-log.ts";
import {
  isAboutRequest,
  type State,
  type Status,
  statusOf,
  type Thread,
  threadIdOf,
  unreadIn,
} from "./log.ts";
import { type Name, namesOf } from "./names.ts";
import type { Stored } from "./stored.ts";

export interface WaitingBatch {
  readonly id: string;
  readonly items: Some<Item>;
}

export function waitingBatches({ threads, batches }: State): WaitingBatch[] {
  const unread = [...threads.values()].flatMap(unreadIn);
  const byBatch = Map.groupBy(unread, ({ batch }) => batch);
  const inOrderSent = [...batches].toSorted(([oneId, one], [otherId, other]) =>
    `${one.created} ${oneId}` < `${other.created} ${otherId}` ? -1 : 1,
  );
  return inOrderSent.flatMap(([id]) => {
    const [first, ...rest] = byBatch.get(id)?.map(({ item }) => item) ?? [];
    return first ? [{ id, items: [first, ...rest] }] : [];
  });
}

export interface KnownComment extends Name {
  readonly comment: Comment;
  readonly status: Status | "unsent";
  readonly thread?: Thread;
  readonly unsent: readonly (Comment | Reply)[];
}
interface Known extends Pick<Stored, "unsent" | "numberedComments"> {
  readonly state: State;
}
export function knownComments(known: Known): ReadonlyMap<string, KnownComment> {
  const { state, unsent, numberedComments } = known;
  const started = Map.groupBy(unsent.filter(hasBody), threadIdOf);
  return new Map(
    [...namesOf(numberedComments)].flatMap(([id, name]): [string, KnownComment][] => {
      const begun = state.threads.get(id);
      const thread = begun && !isAboutRequest(begun) ? begun : undefined;
      const own = started.get(id) ?? [];
      const comment = own.find((item) => item.motivation === "commenting") ?? thread?.comment;
      const status = own.length > 0 || !thread ? "unsent" : statusOf(thread);
      const said = { ...(thread && { thread }), unsent: own };
      return comment ? [[id, { ...name, comment, status, ...said }]] : [];
    }),
  );
}

export const isUnfinished = ({ status }: Pick<KnownComment, "status">): boolean =>
  ["read", "in-progress", "question"].includes(status);
