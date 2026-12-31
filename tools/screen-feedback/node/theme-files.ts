import { existsSync, type FSWatcher, mkdirSync, readdirSync, rmSync, watch } from "node:fs";
import { basename, dirname, join } from "node:path";

import { NotSet } from "../core/open-settings.ts";
import type { Theme } from "../core/ready-made.ts";
import { readTheme, textOfTheme } from "../core/theme-file.ts";
import { behindLinks, textIn, writeAside } from "./write-aside.ts";

interface ThemeFile {
  readonly path: string;
  readonly place: string;
  readonly theme: Theme | undefined;
  readonly before: Theme | undefined;
  readonly mistakes: readonly string[];
}

const ending = ".json";

function namesIn(folder: string): string[] {
  try {
    return readdirSync(folder)
      .filter((name) => name.endsWith(ending))
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

const fileNameFor = (name: string): string =>
  name
    .toLowerCase()
    .replaceAll(/[^\p{Letter}\p{Mark}\p{Number}]+/gu, "-")
    .replaceAll(/^-|-$/g, "") || "theme";

export function themeFiles(folder: string) {
  const lastGood = new Map<string, Theme>();

  function readFile(name: string): ThemeFile | undefined {
    const path = join(folder, name);
    const place = `${basename(folder)}/${name}`;
    const before = lastGood.get(path);
    let text: string | undefined;
    try {
      text = textIn(path);
    } catch (error) {
      const mistakes = [`${place}: ${(error as Error).message}`];
      return { path, place, theme: undefined, before, mistakes };
    }
    if (text === undefined) {
      return undefined;
    }
    const { theme, mistakes = [] } = readTheme(text, place);
    if (theme) {
      lastGood.set(path, theme);
    }
    return { path, place, theme, before, mistakes };
  }
  function readAll(): ThemeFile[] {
    const files = namesIn(folder).flatMap((name) => readFile(name) ?? []);
    for (const path of lastGood.keys()) {
      if (!files.some((file) => file.path === path)) {
        lastGood.delete(path);
      }
    }
    return files;
  }

  function filesNamed(name: string): ThemeFile[] {
    const files = readAll();
    const broken = files.find(({ theme, before }) => !theme && before?.name === name);
    if (broken) {
      throw new NotSet(`${broken.mistakes.join(" ")} Correct it first.`);
    }
    return files.filter(({ theme }) => theme?.name === name);
  }

  function writeNew(theme: Theme): void {
    mkdirSync(folder, { recursive: true });
    const wished = fileNameFor(theme.name);
    for (let count = 1; ; count += 1) {
      const path = join(folder, `${wished}${count === 1 ? "" : `-${count}`}${ending}`);
      if (!existsSync(path) && writeAside(path, () => newTextFor(path, theme))) {
        return;
      }
    }
  }
  const newTextFor = (path: string, theme: Theme): string | undefined =>
    existsSync(path) ? undefined : textOfTheme(theme);

  return {
    read(): { themes: readonly Theme[]; mistakes: readonly string[] } {
      const found = readAll().map(({ theme, before, ...file }) => ({
        ...file,
        theme: theme ?? before,
      }));
      const byName = Map.groupBy(found, ({ theme }) => theme?.name);
      byName.delete(undefined);
      const several = [...byName].flatMap(([name, files]) => {
        const places = files.map(({ place }) => place);
        return files.length > 1
          ? [`${places.join(" and ")} have the same name, "${name}". The first one counts.`]
          : [];
      });
      return {
        themes: [...byName.values()].flatMap(([first]) => first?.theme ?? []),
        mistakes: [...found.flatMap(({ mistakes }) => mistakes), ...several],
      };
    },
    keep(theme: Theme): void {
      const [file] = filesNamed(theme.name);
      if (!file) {
        writeNew(theme);
        return;
      }
      writeAside(behindLinks(file.path), () => {
        const isStillIt = readFile(basename(file.path))?.theme?.name === theme.name;
        if (!isStillIt) {
          throw new NotSet(`${file.place} was just changed. Try again.`);
        }
        return textOfTheme(theme);
      });
    },
    drop(name: string): void {
      for (const { path } of filesNamed(name)) {
        rmSync(path, { force: true });
      }
    },
    watch(changed: () => void, cleanUp: AsyncDisposableStack): void {
      let inside: FSWatcher | undefined;
      function follow(): void {
        inside?.close();
        try {
          inside = watch(folder, changed);
          inside.on("error", () => inside?.close());
        } catch {
          inside = undefined;
        }
      }
      mkdirSync(dirname(folder), { recursive: true });
      const around = watch(dirname(folder), (_kind, name) => {
        if (name === basename(folder)) {
          follow();
          changed();
        }
      });
      follow();
      cleanUp.defer(() => {
        around.close();
        inside?.close();
      });
    },
  };
}
