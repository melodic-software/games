import type { Presence } from "./contracts.ts";
import type { Fact } from "./generated/feedback-log.ts";
import { newestIn, newestOf, type State, statusOf, type Thread } from "./log.ts";
import { waitingBatches } from "./query.ts";
import { wordsOf } from "./words.ts";

/** What the agent said that it does. */
export interface Step {
  readonly words: string;
  /** The comment that it is about. A step of its own is about none. */
  readonly comment?: string;
}
/**
 * Only what is known. An agent that says nothing may be busy or gone, so nothing here tells which.
 * Unread: sent, and nobody has said that they read it. Silent: it had something to do, but has said
 * nothing for a while. Away: it has nothing to do and does not listen.
 */
export type AgentNow =
  | { readonly is: "listens" }
  | { readonly is: "unread"; readonly since: string; readonly lastActive: string }
  | { readonly is: "read"; readonly since: string }
  | { readonly is: "works"; readonly since: string; readonly step: Step }
  | { readonly is: "silent"; readonly since: string; readonly step?: Step }
  | { readonly is: "away"; readonly lastActive: string };

interface Known {
  readonly presence: Presence;
  readonly facts: readonly Fact[];
  readonly state: State;
}
interface Busy {
  readonly at: string;
  readonly step?: Step;
}

export const minuteMilliseconds = 60_000;
// Why: tests or a build can take this long, and after it nobody should trust that the work goes on.
export const patienceMinutes = 5;

const saidIn = (facts: readonly Fact[]): string[] =>
  facts.flatMap((fact) => {
    if (fact.type === "answered") {
      return [fact.answer.created];
    }
    return fact.type === "acknowledged" ? [fact.at] : [];
  });

function busyWith({ comment, messages }: Thread): Busy[] {
  const newest = newestIn(messages);
  switch (statusOf({ comment, messages })) {
    case "working":
      return newest
        ? [
            {
              at: newest.item.created,
              step: { words: wordsOf(newest.item), comment: comment.id },
            },
          ]
        : [];
    case "received":
      return newest?.by === "person" ? [{ at: newest.receivedAt ?? "" }] : [];
    default:
      return [];
  }
}

// Why: the newest step counts, and something that was only read counts when there is no step.
function busyNow({ presence: { step }, state }: Known): Busy | undefined {
  const all = [...state.threads.values()].flatMap(busyWith);
  if (step) {
    all.push({ at: step.at, step: { words: step.words } });
  }
  const steps = all.filter((one) => one.step);
  return (steps.length > 0 ? steps : all)
    .toSorted((one, other) => one.at.localeCompare(other.at))
    .at(-1);
}

/** Derived each time, so the panel cannot say anything that contradicts the facts. */
export function agentNow(known: Known, now: number): AgentNow {
  const { presence, facts, state } = known;
  const { isListening, lastHeard: lastActive } = presence;
  // Why: who listens says nothing about the work, and it may even be another agent.
  const lastSaid = newestOf([...saidIn(facts), presence.step?.at ?? ""]);
  const isFresh = now - Date.parse(lastSaid) < patienceMinutes * minuteMilliseconds;
  const busy = busyNow(known);
  if (busy?.step && isFresh) {
    return { is: "works", since: busy.at, step: busy.step };
  }
  const [waiting] = waitingBatches(state);
  if (waiting && !isListening) {
    return { is: "unread", since: state.batches.get(waiting.id)?.created ?? "", lastActive };
  }
  if (busy && isFresh) {
    return { is: "read", since: busy.at };
  }
  if (isListening) {
    return { is: "listens" };
  }
  return busy
    ? { is: "silent", since: lastSaid, ...(busy.step && { step: busy.step }) }
    : { is: "away", lastActive };
}
