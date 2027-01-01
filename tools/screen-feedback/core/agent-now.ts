import type { Presence } from "./contracts.ts";
import type { LogEvent } from "./generated/feedback-log.ts";
import { type AnyThread, isAboutRequest, newestIn, newestOf, type State, statusOf } from "./log.ts";
import { waitingBatches } from "./query.ts";
import { textOf } from "./text.ts";

export interface Step {
  readonly text: string;
  readonly comment?: string;
}
export type AgentNow =
  | { readonly is: "available" }
  | { readonly is: "unread"; readonly since: string; readonly lastActive?: string }
  | { readonly is: "read"; readonly since: string }
  | { readonly is: "working"; readonly since: string; readonly step: Step }
  | { readonly is: "not-responding"; readonly since: string; readonly step?: Step }
  | { readonly is: "offline"; readonly lastActive?: string };

interface Known {
  readonly presence: Presence;
  readonly events: readonly LogEvent[];
  readonly state: State;
}
interface Busy {
  readonly at: string;
  readonly step?: Step;
}

export const minuteMilliseconds = 60_000;
export const patienceMinutes = 5;

const saidIn = (events: readonly LogEvent[]): string[] =>
  events.flatMap((event) => {
    if (event.type === "replied") {
      return [event.reply.created];
    }
    if (event.type === "requested") {
      return [event.request.created];
    }
    return event.type === "sent" ? [] : [event.at];
  });

function busyWith(thread: AnyThread): Busy[] {
  const newest = newestIn(thread.messages);
  const about = isAboutRequest(thread) ? {} : { comment: thread.comment.id };
  switch (statusOf(thread)) {
    case "in-progress":
      return newest?.by === "agent"
        ? [{ at: newest.item.created, step: { text: textOf(newest.item), ...about } }]
        : [];
    case "read":
      return newest?.by === "user" ? [{ at: newest.readAt ?? "" }] : [];
    default:
      return [];
  }
}

function busyNow({ presence: { step }, state }: Known): Busy | undefined {
  const all = [...state.threads.values()].flatMap(busyWith);
  if (step) {
    all.push({ at: step.at, step: { text: step.text } });
  }
  const steps = all.filter((one) => one.step);
  return (steps.length > 0 ? steps : all)
    .toSorted((one, other) => one.at.localeCompare(other.at))
    .at(-1);
}

export function agentNow(known: Known, now: number): AgentNow {
  const { presence, events, state } = known;
  const { isListening, lastHeard = "" } = presence;
  const lastSaid = newestOf([...saidIn(events), presence.step?.at ?? ""]);
  const lastSign = newestOf([lastSaid, lastHeard]);
  const active = lastSign !== "" && { lastActive: lastSign };
  const isFresh = now - Date.parse(lastSaid) < patienceMinutes * minuteMilliseconds;
  const busy = busyNow(known);
  if (busy?.step && isFresh) {
    return { is: "working", since: busy.at, step: busy.step };
  }
  const [waiting] = waitingBatches(state);
  if (waiting && !isListening) {
    return { is: "unread", since: state.batches.get(waiting.id)?.created ?? "", ...active };
  }
  if (busy && isFresh) {
    return { is: "read", since: busy.at };
  }
  if (isListening) {
    return { is: "available" };
  }
  return busy
    ? { is: "not-responding", since: lastSaid, ...(busy.step && { step: busy.step }) }
    : { is: "offline", ...active };
}
