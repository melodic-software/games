import { existsSync, type FSWatcher, watch } from "node:fs";
import { open } from "node:fs/promises";
import { dirname } from "node:path";

const restMilliseconds = 250;
const withoutEventMilliseconds = 5000;

/** Another mark says that the file may have another content. It fails if the file cannot be read. */
export async function markOf(file: string): Promise<string> {
  await using opened = await open(file);
  const { dev, ino, size, mtimeNs, ctimeNs } = await opened.stat({ bigint: true });
  return [dev, ino, size, mtimeNs, ctimeNs].join();
}

function folderToWatch(file: string): string {
  const folder = dirname(file);
  return folder === file || existsSync(folder) ? folder : folderToWatch(folder);
}

/**
 * Tells how it stands with these files at the beginning, and then each time one of them comes, goes
 * or changes. It waits until they rest, so nobody is told of a file that is only half copied. The
 * disk says when something happens. A network folder or a disk that is plugged in may say nothing, so
 * it also looks by itself now and then. Ends with the function that it gives back.
 */
export function watchFiles(files: readonly string[], changed: () => void): () => void {
  let watchers: readonly FSWatcher[] = [];
  let timer: NodeJS.Timeout | undefined;
  let isOver = false;
  let hasEvent = false;
  let seen = "";
  let told: string | undefined;

  function lookIn(milliseconds: number): void {
    clearTimeout(timer);
    timer = setTimeout(look, milliseconds);
  }
  function happened(): void {
    hasEvent = true;
    lookIn(restMilliseconds);
  }
  function watcherOf(folder: string): FSWatcher[] {
    try {
      return [watch(folder, { persistent: false }, happened).on("error", happened)];
    } catch {
      return [];
    }
  }
  function stopWatching(): void {
    for (const watcher of watchers) {
      watcher.close();
    }
  }
  async function look(): Promise<void> {
    hasEvent = false;
    stopWatching();
    watchers = [...new Set(files.map(folderToWatch))].flatMap(watcherOf);
    const marks = await Promise.all(files.map((file) => markOf(file).catch(() => "missing")));
    if (isOver) {
      return;
    }
    const now = marks.join("\n");
    const isResting = now === seen && !hasEvent;
    seen = now;
    lookIn(isResting ? withoutEventMilliseconds : restMilliseconds);
    if (isResting && now !== told) {
      told = now;
      changed();
    }
  }
  void look();
  return () => {
    isOver = true;
    clearTimeout(timer);
    stopWatching();
  };
}
