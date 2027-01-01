import { existsSync, type FSWatcher, watch } from "node:fs";
import { basename, dirname } from "node:path";

const nearestFolder = (folder: string): string =>
  existsSync(folder) ? folder : nearestFolder(dirname(folder));

interface Given {
  readonly folder: string;
  readonly isWanted: (name: string) => boolean;
  readonly changed: () => void;
}

export function watchFolder(given: Given, cleanUp: AsyncDisposableStack): void {
  const { folder, isWanted, changed } = given;
  let watcher: FSWatcher | undefined;
  function follow(): void {
    watcher?.close();
    const watched = nearestFolder(folder);
    watcher = watch(watched, (_kind, name) => {
      const isElsewhere = nearestFolder(folder) !== watched || name === basename(watched);
      if (isElsewhere) {
        follow();
      }
      if (isElsewhere || (name !== null && isWanted(name))) {
        changed();
      }
    });
    if (nearestFolder(folder) !== watched) {
      follow();
    }
  }
  follow();
  cleanUp.defer(() => watcher?.close());
}
