import type { FileToKeep, Sharing, Storage } from "../../core/contracts.ts";
import { wholeOf } from "../../core/files.ts";
import { memoryStorage } from "../../core/memory-storage.ts";

export function withFallback(first: Storage, gaveUp: () => void): Storage {
  const memory = memoryStorage();
  let isWorking = true;

  function giveUp(): void {
    isWorking = false;
    gaveUp();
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
    await on((storage) => storage.keepFile({ ...file, content: inOnePiece(whole) }));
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
    append: (events) => on((storage) => storage.append(events)),
    clearLog: () => on((storage) => storage.clearLog()),
    keep: (item) => on((storage) => storage.keep(item)),
    drop: (id) => on((storage) => storage.drop(id)),
    giveNumber: (numbered) => on((storage) => storage.giveNumber(numbered)),
    keepSeen: (comment, time) => on((storage) => storage.keepSeen(comment, time)),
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
