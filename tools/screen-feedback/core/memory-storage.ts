import type { NumberedComment, Storage, Stored } from "./contracts.ts";
import type { Comment, Fact, Reply } from "./generated/feedback-log.ts";
import type { SettingsPlace } from "./open-settings.ts";
import type { Given } from "./settings.ts";

/** For a page that cannot store anything, and for tests. */
export function memoryStorage(): Storage {
  const facts: Fact[] = [];
  const unsent = new Map<string, Comment | Reply>();
  const numberedComments: NumberedComment[] = [];
  const files = new Map<string, Uint8Array>();
  return {
    load: async (): Promise<Stored> => ({
      facts: [...facts],
      unsent: [...unsent.values()],
      numberedComments: [...numberedComments],
    }),
    async append(more) {
      facts.push(...more);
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
    async keepFile({ id, content }) {
      files.set(id, new Uint8Array((await Array.fromAsync(content)).flatMap((part) => [...part])));
    },
    readFile: async (id) => files.get(id),
    async keepOnlyFiles(named) {
      for (const id of [...files.keys()].filter((one) => !named.has(one))) {
        files.delete(id);
      }
    },
  };
}

/** The same for settings. */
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
