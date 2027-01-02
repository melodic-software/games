import { hasBody } from "./annotation.ts";
import type { Storage } from "./contracts.ts";
import type { Comment } from "./generated/feedback-log.ts";
import { commentThreads, emptyState, merge } from "./log.ts";
import { memoryStorage } from "./memory-storage.ts";

/**
 * For a page that keeps the comments itself. "read" gives those of earlier, once at the start.
 * "keep" gets all of them after each change, also a sentence that is not finished, and without those
 * that the person deleted. "opened" says which comment the person opens, such as to go to its second
 * in a sound.
 */
export interface CommentsOfPage {
  read(): readonly Comment[];
  keep(comments: readonly Comment[]): void;
  opened?(comment: Comment): void;
}

export async function storageOfPage({ read, keep }: CommentsOfPage): Promise<Storage> {
  const storage = memoryStorage();
  for (const comment of read()) {
    await storage.keep(comment);
  }
  async function tell(): Promise<void> {
    const { events, drafts } = await storage.load();
    const sent = commentThreads(merge(emptyState, events)).map(({ comment }) => comment);
    const written = drafts.filter(hasBody).filter((item) => item.motivation === "commenting");
    const newest = new Map([...sent, ...written].map((comment) => [comment.id, comment]));
    keep([...newest.values()].filter((comment) => comment["sf:status"] !== "withdrawn"));
  }
  return {
    ...storage,
    async append(events) {
      await storage.append(events);
      await tell();
    },
    async keep(item) {
      await storage.keep(item);
      await tell();
    },
    async drop(id) {
      await storage.drop(id);
      await tell();
    },
  };
}
