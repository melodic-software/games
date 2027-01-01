import type { FileToKeep, Sharing, Storage } from "../../core/contracts.ts";
import { wholeOf } from "../../core/files.ts";
import type { LogEvent } from "../../core/generated/feedback-log.ts";
import { memoryStorage } from "../../core/memory-storage.ts";

export type NotKept = "anything" | "file";

export function withFallback(first: Storage, tellNotKept: (what: NotKept) => void): Storage {
  const memory = memoryStorage();
  const undelivered = new Map<string, readonly string[]>();
  let isWorking = true;

  function giveUp(): void {
    isWorking = false;
    tellNotKept("anything");
  }
  async function on<Result>(act: (storage: Storage) => Promise<Result>): Promise<Result> {
    if (isWorking) {
      try {
        return await act(first);
      } catch {
        giveUp();
      }
    }
    return act(memory);
  }
  async function keepFile({ content, ...file }: FileToKeep): Promise<void> {
    const whole = await wholeOf(content);
    const keepIn = (storage: Storage): Promise<void> =>
      storage.keepFile({ ...file, content: inOnePiece(whole) });
    try {
      await keepIn(isWorking ? first : memory);
    } catch {
      await keepIn(memory);
      tellNotKept("file");
    }
  }
  const dropThere = (id: string): Promise<void> => first.drop(id).catch(() => undefined);
  async function follow(event: LogEvent): Promise<void> {
    if (event.type === "sent") {
      undelivered.set(
        event.batch.id,
        event.batch.first.items.map(({ id }) => id),
      );
    } else if (event.type === "acknowledged") {
      await Promise.all((undelivered.get(event.batch) ?? []).map(dropThere));
      undelivered.delete(event.batch);
    }
  }
  async function append(events: readonly LogEvent[]): Promise<void> {
    await on((storage) => storage.append(events));
    if (!isWorking) {
      await Promise.all(events.map(follow));
    }
  }
  async function drop(id: string): Promise<void> {
    await on((storage) => storage.drop(id));
    if (!(isWorking || [...undelivered.values()].flat().includes(id))) {
      await dropThere(id);
    }
  }
  const turnOf =
    ({ turn }: Sharing): Sharing["turn"] =>
    async (act) => {
      let hasBegun = false;
      if (isWorking) {
        try {
          return await turn((news) => {
            hasBegun = true;
            return act(news);
          });
        } catch (error) {
          if (hasBegun) {
            throw error;
          }
          giveUp();
        }
      }
      return act(undefined);
    };
  const { sharing } = first;
  return {
    load: () => on((storage) => storage.load()),
    append,
    clearLog: () => on((storage) => storage.clearLog()),
    keep: (item) => on((storage) => storage.keep(item)),
    drop,
    giveNumber: (numbered) => on((storage) => storage.giveNumber(numbered)),
    keepLastRead: (comment, time) => on((storage) => storage.keepLastRead(comment, time)),
    keepOnlyFiles: (named) => on((storage) => storage.keepOnlyFiles(named)),
    keepFile,
    readFile: async (id, mostBytes) =>
      (await memory.readFile(id, mostBytes)) ??
      (await first.readFile(id, mostBytes).catch(() => undefined)),
    ...(sharing && { sharing: { onNews: sharing.onNews, turn: turnOf(sharing) } }),
  };
}

async function* inOnePiece(whole: Uint8Array): AsyncGenerator<Uint8Array> {
  yield whole;
}
