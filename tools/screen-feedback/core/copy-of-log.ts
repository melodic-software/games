import { newBatch } from "./annotation.ts";
import { filesOf } from "./files.ts";
import type { Comment, FeedbackLog, LogEvent, Reply } from "./generated/feedback-log.ts";
import type { State } from "./log.ts";
import type { Reason } from "./refused.ts";
import { whyNotSent } from "./sendable.ts";

type Item = Comment | Reply;

export const formatOfLog = { format: "feedback-log", version: 1 } as const;
export const nameOfLog = "feedback-log.json";
export const nameOfFiles = "files";

export const textOfLog = (events: readonly LogEvent[]): string => {
  const log: FeedbackLog = { ...formatOfLog, events: [...events] };
  return `${JSON.stringify(log, undefined, 2)}\n`;
};
export const folderOfFile = (id: string): string => id.replace("urn:uuid:", "");
const mostLettersOfName = 80;
export const portableName = (name: string): string =>
  name
    .replaceAll(/[\p{Cc}\\/:*?"<>|]/gu, "_")
    .slice(-mostLettersOfName)
    .replace(/^\.+/, "") || "file";
export const filesIn = (events: readonly LogEvent[]): Set<string> =>
  new Set(
    events.flatMap((event) =>
      event.type === "sent" ? event.batch.first.items.flatMap(filesOf) : [],
    ),
  );

interface Unsent {
  readonly items: readonly Item[];
  readonly state: State;
  readonly at: string;
}
export function withUnsent(events: readonly LogEvent[], { items, state, at }: Unsent) {
  const whyNot = new Map<string, Reason>();
  const [first, ...others] = items.filter((item) => {
    const reason = whyNotSent(item, state, items);
    if (reason !== undefined && reason !== "nothing-said") {
      whyNot.set(item.id, reason);
    }
    return reason === undefined;
  });
  const batch = first && newBatch([first, ...others], at);
  return { events: [...events, ...(batch ? [{ type: "sent", batch } as const] : [])], whyNot };
}
