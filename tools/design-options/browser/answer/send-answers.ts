import { type Saving, saving } from "@melodic-software/design-system";

import { blocked, takenOver } from "../../core/conflict-status.ts";
import type { Sent } from "../../core/plan.ts";

export type Trouble =
  | { readonly kind: "unreachable"; readonly error: unknown }
  | { readonly kind: "taken over"; readonly reason: string }
  | { readonly kind: "blocked"; readonly reason: string };

interface Given<Answer> {
  readonly opening: Pick<Sent, "visit" | "edition">;
  readonly start: Answer;
  readonly tell: (trouble: Trouble | undefined) => void;
  readonly arrived: (answer: Answer, response: Response) => void | Promise<void>;
}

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

/** Sends one answer after another, until this page is over. */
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
  function end(reason: string, kind: "taken over" | "blocked" = "taken over"): void {
    tellUntilOver({ kind, reason });
    isOver = true;
    saver.node.hidden = true;
  }
  const saver: Saving<Answer> = saving({
    async send(answer, signal) {
      knows.add(answer.changedAt);
      try {
        const response = await post("/answer", { ...opening, knows: [...knows], answer }, signal);
        if (response.status === takenOver || response.status === blocked) {
          end(await response.text(), response.status === blocked ? "blocked" : "taken over");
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
