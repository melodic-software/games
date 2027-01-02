import { hasBody, type Item, type Some } from "./annotation.ts";
import { agentsAskedBy } from "./for-agents.ts";
import type { Comment, Reply } from "./generated/feedback-log.ts";
import {
  isAboutRequest,
  type State,
  type Status,
  statusOf,
  type Thread,
  threadIdOf,
  unacknowledgedIn,
} from "./log.ts";
import { type Name, namesOf } from "./names.ts";
import type { Stored } from "./stored.ts";

export interface WaitingBatch {
  readonly id: string;
  readonly items: Some<Item>;
  /** The id that the page or the agent gave each request, by the id that it has in the log. */
  readonly requests: ReadonlyMap<string, string>;
  readonly agents: ReadonlySet<string | undefined>;
}

export function waitingBatches(state: State): WaitingBatch[] {
  const { threads, batches } = state;
  const unacknowledged = [...threads.values()].flatMap(unacknowledgedIn);
  const byBatch = Map.groupBy(unacknowledged, ({ batch }) => batch);
  const requests = new Map(
    [...threads.values()]
      .filter(isAboutRequest)
      .map(({ request }) => [request.id, request["sf:request"].id]),
  );
  const inOrderSent = [...batches].toSorted(([oneId, one], [otherId, other]) =>
    `${one.created} ${oneId}` < `${other.created} ${otherId}` ? -1 : 1,
  );
  return inOrderSent.flatMap(([id]) => {
    const [first, ...rest] = byBatch.get(id)?.map(({ item }) => item) ?? [];
    if (!first) {
      return [];
    }
    const items: Some<Item> = [first, ...rest];
    return [{ id, items, requests, agents: agentsAskedBy(state, items) }];
  });
}

export interface KnownComment extends Name {
  readonly comment: Comment;
  readonly status: Status | "draft";
  readonly thread?: Thread;
  readonly drafts: readonly (Comment | Reply)[];
}
interface Known extends Pick<Stored, "drafts" | "numberedComments"> {
  readonly state: State;
}
export function knownComments(known: Known): ReadonlyMap<string, KnownComment> {
  const { state, drafts, numberedComments } = known;
  const started = Map.groupBy(drafts.filter(hasBody), threadIdOf);
  return new Map(
    [...namesOf(numberedComments)].flatMap(([id, name]): [string, KnownComment][] => {
      const begun = state.threads.get(id);
      const thread = begun && !isAboutRequest(begun) ? begun : undefined;
      const own = started.get(id) ?? [];
      const comment = own.find((item) => item.motivation === "commenting") ?? thread?.comment;
      const status = own.length > 0 || !thread ? "draft" : statusOf(thread);
      const said = { ...(thread && { thread }), drafts: own };
      return comment ? [[id, { ...name, comment, status, ...said }]] : [];
    }),
  );
}

export const isUnfinished = ({ status }: Pick<KnownComment, "status">): boolean =>
  ["read", "in-progress", "question"].includes(status);
