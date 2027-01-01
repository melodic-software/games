import { type Saving, saving } from "@melodic-software/design-system";

import type {
  BlindAnswer,
  BlindOpening,
  BlindReceipt,
  BlindSent,
  Reveal,
} from "../../core/blind-round.ts";
import { takenOver } from "../../core/conflict-status.ts";
import { post, refuseTrouble, type Trouble } from "../answer/save-answer.ts";

const pauseMilliseconds = 300;

interface Given {
  readonly opening: BlindOpening;
  readonly tell: (trouble: Trouble | undefined) => void;
  readonly revealed: (reveal: Reveal) => void;
}

export function openBlindSaving({ opening, tell, revealed }: Given) {
  const { visit, answer } = opening;
  const knows = new Set([answer.changedAt]);
  let isTakenOver = false;

  async function send(content: BlindAnswer, signal: AbortSignal): Promise<void> {
    knows.add(content.changedAt);
    const sent: BlindSent = { visit, knows: [...knows], answer: content };
    const response = await post("/answer", sent, signal);
    if (response.status === takenOver) {
      isTakenOver = true;
      saver.node.hidden = true;
      tell({ kind: "taken over" });
      return;
    }
    const { reveal }: BlindReceipt = await (await refuseTrouble(response)).json();
    tell(undefined);
    if (reveal) {
      revealed(reveal);
    }
  }
  const saver: Saving<BlindAnswer> = saving({
    send: (content, signal) =>
      send(content, signal).catch((error: unknown) => {
        tell({ kind: "unreachable", error });
        throw error;
      }),
  });
  return {
    node: saver.node,
    save(content: BlindAnswer): void {
      if (!isTakenOver) {
        saver.give(content, pauseMilliseconds);
      }
    },
  };
}
