import {
  existsSync,
  type FSWatcher,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  watch,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

import { NotSet, type SettingsPlace } from "../core/open-settings.ts";
import type { Given } from "../core/settings.ts";

const pathInRepository = join(".screen-feedback", "settings.json");
const fileOfUser = (): string =>
  join(
    process.env.XDG_CONFIG_HOME || join(homedir(), ".config"),
    "screen-feedback",
    "settings.json",
  );

function textOf(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return "{}";
    }
    throw error;
  }
}
function objectIn(text: string): Given | undefined {
  try {
    const found: unknown = JSON.parse(text);
    return typeof found === "object" && found !== null && !Array.isArray(found)
      ? (found as Given)
      : undefined;
  } catch {
    return undefined;
  }
}

const behindLinks = (path: string): string => (existsSync(path) ? realpathSync(path) : path);

function nearestFolder(path: string): string {
  const folder = dirname(path);
  return existsSync(folder) ? folder : nearestFolder(folder);
}
function watchFile(path: string, changed: () => void, cleanUp: AsyncDisposableStack): void {
  let watcher: FSWatcher | undefined;
  function follow(): void {
    watcher?.close();
    const folder = nearestFolder(path);
    watcher = watch(folder, (_kind, name) => {
      const isElsewhere = nearestFolder(path) !== folder || name === basename(folder);
      if (isElsewhere) {
        follow();
      }
      if (isElsewhere || name === basename(path)) {
        changed();
      }
    });
    if (nearestFolder(path) !== folder) {
      follow();
    }
  }
  follow();
  cleanUp.defer(() => watcher?.close());
}

const waitMilliseconds = 10;
const mostWaits = 200;
function begin(written: string): void {
  for (let waits = 0; ; waits += 1) {
    try {
      writeFileSync(written, "", { flag: "wx" });
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
        throw error;
      }
      if (waits === mostWaits) {
        throw new NotSet(`${written} is left from a program that was stopped. Delete it first.`);
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMilliseconds);
    }
  }
}

interface SettingsFiles extends SettingsPlace {
  watch(changed: () => void, cleanUp: AsyncDisposableStack): void;
}

export function settingsFiles(workingCopy: string): SettingsFiles {
  const paths = {
    repository: behindLinks(join(workingCopy, pathInRepository)),
    user: behindLinks(fileOfUser()),
  };
  const lastGood = new Map<string, Given>();

  function read(path: string): { given: Given; mistakes: string[] } {
    const found = objectIn(textOf(path));
    if (found) {
      lastGood.set(path, found);
      return { given: found, mistakes: [] };
    }
    const before = lastGood.get(path);
    const holds = before ? "what it said before still holds" : "nothing in it holds";
    return { given: before ?? {}, mistakes: [`${path} is not an object in JSON, so ${holds}.`] };
  }

  return {
    read() {
      const [repository, user] = [read(paths.repository), read(paths.user)];
      return {
        given: { repository: repository.given, user: user.given },
        mistakes: [...repository.mistakes, ...user.mistakes],
      };
    },
    keep(layer, name, value) {
      const path = paths[layer];
      const written = `${path}.new`;
      mkdirSync(dirname(path), { recursive: true });
      begin(written);
      try {
        const { given, mistakes } = read(path);
        if (mistakes.length > 0) {
          throw new NotSet(`${path} is not an object in JSON. Correct it first.`);
        }
        const { [name]: _before, ...others } = given;
        const next = value === undefined ? others : { ...others, [name]: value };
        writeFileSync(written, `${JSON.stringify(next, undefined, 2)}\n`);
        renameSync(written, path);
      } catch (error) {
        rmSync(written, { force: true });
        throw error;
      }
    },
    watch(changed, cleanUp) {
      for (const path of Object.values(paths)) {
        watchFile(path, changed, cleanUp);
      }
    },
  };
}
