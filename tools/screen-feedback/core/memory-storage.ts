import type { Storage } from "./contracts.ts";
import { wholeOf } from "./files.ts";
import type { Comment, LogEvent, Reply } from "./generated/feedback-log.ts";
import type { SettingsPlace } from "./open-settings.ts";
import { type Given, type Layer, type OwnTheme, withChanges } from "./settings.ts";
import type { NumberedComment, Stored } from "./stored.ts";

export function memoryStorage(): Storage {
  const events: LogEvent[] = [];
  const unsent = new Map<string, Comment | Reply>();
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
  const given: Partial<Record<Layer, Given>> = {};
  let themes: readonly OwnTheme[] = [];
  const others = (layer: Layer, name: string): OwnTheme[] =>
    themes.filter((theme) => theme.from !== layer || theme.name !== name);
  return {
    read: () => ({ given: { ...given }, themes, mistakes: [] }),
    keep(layer, changes) {
      given[layer] = withChanges(given[layer] ?? {}, changes);
    },
    keepTheme(layer, { name, values }) {
      themes = [...others(layer, name), { name, values, from: layer }];
    },
    dropTheme(layer, name) {
      themes = others(layer, name);
    },
  };
}
