import type { Edit } from "../../core/edit.ts";
import type { Response } from "../../core/generated/feedback-log.ts";
import { Refused } from "../../core/refused.ts";
import { isEmptyResponse } from "../../core/response.ts";
import type { Desk, View } from "../slice.ts";

interface Given {
  readonly session: Desk<"keep" | "drop">["session"];
  readonly left: readonly Edit<Response>[];
  readonly changed: () => void;
}

export function unstoredResponses({ session, left, changed }: Given) {
  const held = new Map(left.map((edit) => [edit.item.id, edit]));

  function change(act: () => void): void {
    const wasEmpty = held.size === 0;
    act();
    if ((held.size === 0) !== wasEmpty) {
      changed();
    }
  }
  const release = (id: string): void => change(() => held.delete(id));
  async function storeAgain(edit: Edit<Response>): Promise<void> {
    const { item } = edit;
    try {
      await (isEmptyResponse(item) ? session.drop(edit) : session.keep(edit));
    } catch (error) {
      if (!(error instanceof Refused)) {
        return;
      }
    }
    if (held.get(item.id) === edit) {
      release(item.id);
    }
  }
  return {
    hold: (edit: Edit<Response>): void => change(() => held.set(edit.item.id, edit)),
    release,
    areAny: (): boolean => held.size > 0,
    all: (): readonly Edit<Response>[] => [...held.values()],
    storeAll: (): void => void Promise.all([...held.values()].map(storeAgain)),
    shownIn(view: View): View {
      const stored = view.unsentResponses.filter(({ id }) => !held.has(id));
      const here = [...held.values()].map(({ item }) => item);
      const unsentResponses = [...stored, ...here.filter((item) => !isEmptyResponse(item))];
      return held.size === 0 ? view : { ...view, unsentResponses };
    },
  };
}
