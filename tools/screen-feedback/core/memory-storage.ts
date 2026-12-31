import type { Storage, Stored } from "./contracts.ts";
import type { Comment, Fact, Reply } from "./generated/feedback-log.ts";

export function memoryStorage(): Storage {
  const facts: Fact[] = [];
  const unsent = new Map<string, Comment | Reply>();
  const numberedComments: string[] = [];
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
    async giveNumber(comment) {
      numberedComments.push(comment);
    },
  };
}
