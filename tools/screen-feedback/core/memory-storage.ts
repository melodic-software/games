import type { Item } from "./annotation.ts";
import type { Storage } from "./contracts.ts";
import { wholeOf } from "./files.ts";
import type { LogEvent } from "./generated/feedback-log.ts";
import type { NumberedComment, Stored } from "./stored.ts";

export function memoryStorage(): Storage {
  const events: LogEvent[] = [];
  const drafts = new Map<string, Item>();
  const numberedComments: NumberedComment[] = [];
  const lastRead = new Map<string, string>();
  const files = new Map<string, Uint8Array>();
  return {
    load: async (): Promise<Stored> => ({
      events: [...events],
      drafts: [...drafts.values()],
      numberedComments: [...numberedComments],
      lastRead: Object.fromEntries(lastRead),
    }),
    async append(more) {
      events.push(...more);
    },
    async clearLog() {
      events.length = 0;
      lastRead.clear();
    },
    async keep(item) {
      drafts.set(item.id, item);
    },
    async drop(id) {
      drafts.delete(id);
    },
    async giveNumber(given) {
      numberedComments.push(given);
    },
    async keepLastRead(comment, time) {
      lastRead.set(comment, time);
    },
    async keepFile({ id, content }) {
      files.set(id, await wholeOf(content));
    },
    readFile: async (id) => files.get(id),
    async keepOnlyFiles(named) {
      for (const id of [...files.keys()].filter((one) => !named.has(one))) {
        files.delete(id);
      }
    },
  };
}
