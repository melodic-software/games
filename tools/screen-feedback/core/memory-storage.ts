import type { Item } from "./annotation.ts";
import type { Storage } from "./contracts.ts";
import { wholeOf } from "./files.ts";
import type { LogEvent } from "./generated/feedback-log.ts";
import type { SettingsPlace } from "./open-settings.ts";
import type { Given } from "./settings.ts";
import type { NumberedComment, Stored } from "./stored.ts";

export function memoryStorage(): Storage {
  const events: LogEvent[] = [];
  const unsent = new Map<string, Item>();
  const numberedComments: NumberedComment[] = [];
  const seen = new Map<string, string>();
  const files = new Map<string, Uint8Array>();
  return {
    load: async (): Promise<Stored> => ({
      events: [...events],
      unsent: [...unsent.values()],
      numberedComments: [...numberedComments],
      seen: Object.fromEntries(seen),
    }),
    async append(more) {
      events.push(...more);
    },
    async clearLog() {
      events.length = 0;
      seen.clear();
    },
    async keep(item) {
      unsent.set(item.id, item);
    },
    async drop(id) {
      unsent.delete(id);
    },
    async giveNumber(given) {
      numberedComments.push(given);
    },
    async keepSeen(comment, time) {
      seen.set(comment, time);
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

export function memorySettings(): SettingsPlace {
  const given: Record<string, Given> = {};
  return {
    read: () => ({ given: { ...given }, mistakes: [] }),
    keep(layer, name, value) {
      const { [name]: _before, ...others } = given[layer] ?? {};
      given[layer] = value === undefined ? others : { ...others, [name]: value };
    },
  };
}
