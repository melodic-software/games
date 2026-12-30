import { mkdirSync, readFileSync, renameSync, watch, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

import { NotSet, type SettingsPlace } from "../core/open-settings.ts";
import type { Given } from "../core/settings.ts";

const nameInRepository = "screen-feedback.json";
const fileOfPerson = (): string =>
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

interface SettingsFiles extends SettingsPlace {
  watch(changed: () => void, cleanUp: AsyncDisposableStack): void;
}

/** One file of the working copy and one of the person. Both may also be edited by hand. */
export function settingsFiles(workingCopy: string): SettingsFiles {
  const paths = {
    repository: join(workingCopy, nameInRepository),
    person: fileOfPerson(),
  };
  const lastGood = new Map<string, Given>();

  function read(path: string): { given: Given; mistakes: string[] } {
    const found = objectIn(textOf(path));
    if (found) {
      lastGood.set(path, found);
      return { given: found, mistakes: [] };
    }
    const mistake = `${path} is not an object in JSON, so what it said before still holds.`;
    return { given: lastGood.get(path) ?? {}, mistakes: [mistake] };
  }

  return {
    read() {
      const [repository, person] = [read(paths.repository), read(paths.person)];
      return {
        given: { repository: repository.given, person: person.given },
        mistakes: [...repository.mistakes, ...person.mistakes],
      };
    },
    keep(layer, name, value) {
      const path = paths[layer];
      const { given, mistakes } = read(path);
      if (mistakes.length > 0) {
        // Why: writing it anew would take away what somebody is editing.
        throw new NotSet(`${path} is not an object in JSON. Correct it first.`);
      }
      const { [name]: _before, ...others } = given;
      const next = value === undefined ? others : { ...others, [name]: value };
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(`${path}.new`, `${JSON.stringify(next, undefined, 2)}\n`);
      renameSync(`${path}.new`, path);
    },
    watch(changed, cleanUp) {
      for (const path of Object.values(paths)) {
        mkdirSync(dirname(path), { recursive: true });
        // Why: an editor often puts a new file in the place of the old one, and only the folder hears of that.
        const watcher = watch(dirname(path), (_kind, name) => {
          if (name === basename(path)) {
            changed();
          }
        });
        cleanUp.defer(() => watcher.close());
      }
    },
  };
}
