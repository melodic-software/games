import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import { house, listFiles } from "../repository.ts";

export interface NewGame {
  readonly folder: string;
  readonly engine: string;
  readonly mayBeSold: boolean;
  readonly experiment?: { question: string; measure: string; stopRule: string } | undefined;
}

export const hasStarter = (engine: string): boolean =>
  existsSync(join(house, "tools/repository-checks/create-game/templates", engine, "game.json"));

function nameInCode(folder: string): string {
  return basename(folder).replace(/(?:^|-)([a-z0-9])/g, (_match, letter: string) =>
    letter.toUpperCase(),
  );
}

/** Copies the engine's starter, and puts the new name wherever the starter has a placeholder. */
export function makeGame(root: string, { folder, engine, mayBeSold, experiment }: NewGame): void {
  const starter = `tools/repository-checks/create-game/templates/${engine}`;
  const rename = (text: string): string =>
    text
      .replaceAll("new-game-name", basename(folder))
      .replaceAll("NewGameName", nameInCode(folder))
      .replace('"mayBeSold": false', `"mayBeSold": ${mayBeSold}`);
  for (const path of listFiles(house).filter((file) => file.startsWith(`${starter}/`))) {
    const target = join(root, folder, rename(path.slice(starter.length + 1)));
    mkdirSync(dirname(target), { recursive: true });
    const bytes = readFileSync(join(house, path));
    const text = bytes.toString("utf8");
    const isUnchanged = rename(text) === text;
    writeFileSync(target, isUnchanged ? bytes : rename(text));
  }
  if (experiment) {
    const record = { $schema: "../experiment.schema.json", ...experiment };
    writeFileSync(join(root, folder, "experiment.json"), `${JSON.stringify(record, null, 2)}\n`);
  }
}

/** Gives an empty repository what npm and Git need. Files that are there already stay. */
export function preparePrivateRepository(root: string): void {
  if (!existsSync(join(root, "package.json"))) {
    const template = join(house, "tools/repository-checks/create-game/private-repository");
    copyFileSync(join(template, "package.json"), join(root, "package.json"));
    addLines(join(root, ".gitignore"), readFileSync(join(template, "gitignore.txt"), "utf8"));
  }
}

function addLines(path: string, wanted: string): void {
  const present = existsSync(path) ? readFileSync(path, "utf8") : "";
  const lines = present.split(/\r?\n/);
  const absent = wanted.split("\n").filter((line) => line && !lines.includes(line));
  if (absent.length > 0) {
    const gap = present === "" || present.endsWith("\n") ? "" : "\n";
    writeFileSync(path, `${present}${gap}${absent.join("\n")}\n`);
  }
}
