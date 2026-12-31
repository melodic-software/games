import { mkdirSync, watch } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

import { NotSet, type SettingsPlace } from "../core/open-settings.ts";
import { type Given, isRecord, layers, withChanges } from "../core/settings.ts";
import { themeFiles } from "./theme-files.ts";
import { behindLinks, textIn, writeAside } from "./write-aside.ts";

export const folderInRepository = ".screen-feedback";
export const folderOfUser = (): string =>
  join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "screen-feedback");
const settingsIn = (folder: string): string => behindLinks(join(folder, "settings.json"));
const themesIn = (folder: string): ReturnType<typeof themeFiles> =>
  themeFiles(join(folder, "themes"));

function objectIn(text: string): Given | undefined {
  try {
    const found: unknown = JSON.parse(text);
    return isRecord(found) ? found : undefined;
  } catch {
    return undefined;
  }
}

interface SettingsFiles extends SettingsPlace {
  watch(changed: () => void, cleanUp: AsyncDisposableStack): void;
}

export function settingsFiles(workingCopy: string): SettingsFiles {
  const [ofRepository, ofUser] = [join(workingCopy, folderInRepository), folderOfUser()];
  const paths = { repository: settingsIn(ofRepository), user: settingsIn(ofUser) };
  const themes = { repository: themesIn(ofRepository), user: themesIn(ofUser) };
  const lastGood = new Map<string, Given>();

  function read(path: string): { given: Given; mistakes: string[] } {
    const found = objectIn(textIn(path) ?? "{}");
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
      const own = layers.map((from) => ({ from, ...themes[from].read() }));
      return {
        given: { repository: repository.given, user: user.given },
        themes: own.flatMap(({ from, themes: some }) => some.map((theme) => ({ ...theme, from }))),
        mistakes: [
          ...repository.mistakes,
          ...user.mistakes,
          ...own.flatMap(({ mistakes }) => mistakes),
        ],
      };
    },
    keep(layer, changes) {
      const path = paths[layer];
      writeAside(path, () => {
        const { given, mistakes } = read(path);
        if (mistakes.length > 0) {
          throw new NotSet(`${path} is not an object in JSON. Correct it first.`);
        }
        return `${JSON.stringify(withChanges(given, changes), undefined, 2)}\n`;
      });
    },
    keepTheme: (layer, theme) => themes[layer].keep(theme),
    dropTheme: (layer, name) => themes[layer].drop(name),
    watch(changed, cleanUp) {
      for (const layer of layers) {
        const path = paths[layer];
        mkdirSync(dirname(path), { recursive: true });
        const watcher = watch(dirname(path), (_kind, name) => {
          if (name === basename(path)) {
            changed();
          }
        });
        cleanUp.defer(() => watcher.close());
        themes[layer].watch(changed, cleanUp);
      }
    },
  };
}
