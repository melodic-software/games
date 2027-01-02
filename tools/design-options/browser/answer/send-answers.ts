import { type Saving, saving } from "@melodic-software/design-system";

import { drawnAnew, takenOver } from "../../core/conflict-status.ts";

export type Trouble =
  | { readonly kind: "unreachable"; readonly error: unknown }
  | { readonly kind: "taken over" }
  | { readonly kind: "drawn anew" };

interface Given<Answer> {
  readonly opening: object;
  readonly start: Answer;
  readonly tell: (trouble: Trouble | undefined) => void;
  readonly arrived: (answer: Answer, response: Response) => void | Promise<void>;
}

const endAt = new Map<number, Trouble>([
  [takenOver, { kind: "taken over" }],
  [drawnAnew, { kind: "drawn anew" }],
]);

export const post = (address: string, content: unknown, signal?: AbortSignal): Promise<Response> =>
  fetch(address, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(content),
    ...(signal && { signal }),
  });

export async function refuseTrouble(response: Response): Promise<Response> {
  if (!response.ok) {
    throw new Error(await response.text());
  }
  return response;
}

/** Sends one answer after another, until a newer window or a new draw ends this page. */
export function openSending<Answer extends { readonly changedAt: number }>({
  opening,
  start,
  tell,
  arrived,
}: Given<Answer>) {
  const knows = new Set([start.changedAt]);
  let isOver = false;

  function tellUntilOver(trouble: Trouble | undefined): void {
    if (!isOver) {
      tell(trouble);
    }
  }
  function end(trouble: Trouble): void {
    tellUntilOver(trouble);
    isOver = true;
    saver.node.hidden = true;
  }
  const saver: Saving<Answer> = saving({
    async send(answer, signal) {
      knows.add(answer.changedAt);
      try {
        const response = await post("/answer", { ...opening, knows: [...knows], answer }, signal);
        const ending = endAt.get(response.status);
        if (ending) {
          end(ending);
          return;
        }
        await arrived(answer, await refuseTrouble(response));
      } catch (error) {
        tellUntilOver({ kind: "unreachable", error });
        throw error;
      }
      tellUntilOver(undefined);
    },
  });
  return {
    node: saver.node,
    end,
    get isOver(): boolean {
      return isOver;
    },
    knows: (): number[] => [...knows],
    give(answer: Answer, pauseMilliseconds: number): void {
      if (!isOver) {
        saver.give(answer, pauseMilliseconds);
      }
    },
  };
}
