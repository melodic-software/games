import { randomUUID } from "node:crypto";

import type { DesignAnswer } from "../core/answer.ts";
import type { DesignRoundEvent } from "../core/generated/design-round-event.ts";
import type { ToolEvent } from "../core/generated/tool-event.ts";
import type { Plan } from "../core/plan.ts";

export interface EventsGiven {
  readonly plan: Plan;
  readonly file: string;
  readonly tell: (event: ToolEvent) => void;
  readonly pauseMilliseconds?: number;
}
interface Change {
  readonly now: DesignAnswer;
  readonly told: DesignAnswer | undefined;
}
interface Kind extends Omit<EventsGiven, "file"> {
  readonly dataOf: (answer: DesignAnswer | undefined) => DesignRoundEvent;
  readonly eventsFor: (change: Change) => readonly ToolEvent[];
  readonly isToldAtOnce: (change: Change) => boolean;
}

const usualPauseMilliseconds = 6000;

export const roundEvent = (
  what: "answered" | "finished" | "blocked" | "closed",
  text: string,
  data: DesignRoundEvent,
): ToolEvent => ({
  format: "tool-event",
  version: 1,
  id: randomUUID(),
  name: `design-round.${what}`,
  at: Date.now(),
  from: "open-design-round",
  text,
  data: { ...data },
});
export const countIn = ({ answered, of }: DesignRoundEvent): string =>
  `${answered} of ${of} answered`;

/** When something is told: a choice at once, words when they rest. What is told depends on the kind of round. */
export function openEventFrame({
  plan,
  tell,
  pauseMilliseconds = usualPauseMilliseconds,
  dataOf,
  eventsFor,
  isToldAtOnce,
}: Kind) {
  let told: DesignAnswer | undefined;
  let now: DesignAnswer | undefined;
  let timer: NodeJS.Timeout | undefined;
  let blockedBy: string | undefined;

  function tellChanges(): void {
    clearTimeout(timer);
    if (now) {
      for (const event of eventsFor({ now, told })) {
        blockedBy = undefined;
        tell(event);
      }
      told = now;
    }
  }
  return {
    begin(answer: DesignAnswer): void {
      tellChanges();
      told = answer;
      now = answer;
      blockedBy = undefined;
    },
    hear(answer: DesignAnswer): void {
      now = answer;
      clearTimeout(timer);
      if (isToldAtOnce({ now, told })) {
        tellChanges();
      } else {
        timer = setTimeout(tellChanges, pauseMilliseconds);
      }
    },
    block(text: string): void {
      if (text !== blockedBy) {
        blockedBy = text;
        tell(roundEvent("blocked", text, dataOf(now)));
      }
    },
    close(): ToolEvent {
      tellChanges();
      const round = dataOf(now);
      const state = round.isFinished ? "finished" : "not finished";
      return roundEvent("closed", `${plan.title} is closed, ${state}, ${countIn(round)}.`, round);
    },
  };
}
