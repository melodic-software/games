import { lstatSync } from "node:fs";
import { basename, join } from "node:path/posix";

import type { Report } from "../report.ts";
import {
  type CodeFiles,
  folderOfTheChecks,
  matches,
  type Repository,
  wordsOf,
} from "../repository.ts";
import { foldersNamedIn, homesOf, isFromOthers, isInHome, settingsFile } from "../settings.ts";

const manifest = "module.json";

export function checkLayout(repository: Repository, report: Report): void {
  checkRoot(repository, report);
  checkFolders(repository, report);
  checkCapitals(repository, report);
  checkNames(repository, report);
  checkLinks(repository, report);
}

function checkLinks({ root, files }: CodeFiles, report: Report): void {
  for (const path of files) {
    if (!lstatSync(join(root, path)).isFile()) {
      report.refuse(
        path,
        "is a link or another repository, and the checks cannot look behind it",
        "Copy the files in, or use a released package",
      );
    }
  }
}

function checkRoot({ files, settings }: Repository, report: Report): void {
  const named = foldersNamedIn(settings).map((folder) => folder.split("/")[0] ?? "");
  const known = [...new Set(named)].toSorted((one, other) => one.localeCompare(other));
  const top = new Set(
    files.filter((path) => path.includes("/")).map((path) => path.split("/")[0] ?? ""),
  );
  for (const folder of top) {
    if (!known.includes(folder)) {
      report.refuse(
        `${folder}/`,
        `is not a folder this repository knows. Known: ${known.join(", ")}`,
        `Move it into a library or a tool. A game, an experiment or the code of one project lives in its own repository. A new top folder needs a line in ${settingsFile}`,
      );
    }
  }
  const loose = files.filter((path) => !path.includes("/") && !matches(path, settings.rootFiles));
  for (const path of loose) {
    report.refuse(
      path,
      "lies loose at the top, where everybody sees it first. Private notes end up there by accident",
      "Move it into the folder that uses it, or into docs/. If it is private, keep it outside this repository",
    );
  }
}

function checkFolders({ files, settings }: Repository, report: Report): void {
  for (const home of homesOf(settings)) {
    const inside = files
      .filter((path) => path.startsWith(`${home}/`))
      .map((path) => path.slice(home.length + 1).split("/"));
    for (const folder of new Set(
      inside.filter((parts) => parts.length > 1).map(([name]) => name),
    )) {
      const isPickedFromList = `${home}/${folder}` !== folderOfTheChecks;
      if (isPickedFromList && !files.includes(`${home}/${folder}/${manifest}`)) {
        report.refuse(
          `${home}/${folder}/`,
          `has no ${manifest}, so nothing says what it is`,
          `Add ${manifest}, as the schema in ${home}/ explains. If only leftovers of another branch are there, delete the folder`,
        );
      }
    }
    for (const [name = ""] of inside.filter((parts) => parts.length === 1)) {
      if (!name.endsWith(".schema.json")) {
        report.refuse(
          `${home}/${name}`,
          "belongs to no folder",
          `Move it into the folder in ${home}/ that uses it`,
        );
      }
    }
  }
}

function checkCapitals({ files }: Repository, report: Report): void {
  const seen = new Map<string, string>();
  for (const path of files) {
    const twin = seen.get(path.toLowerCase());
    if (twin) {
      report.refuse(
        path,
        `differs from ${twin} only in capital letters, and Windows and Mac keep just one of them`,
        "Rename one",
      );
    }
    seen.set(path.toLowerCase(), path);
  }
}

export const bannedWord = (name: string, banned: readonly string[]): string | undefined =>
  wordsOf(name).find((word) => banned.includes(word));

/** Shared folders answer to everybody. */
function checkNames({ files, settings }: Repository, report: Report): void {
  const names = files.flatMap((path) => {
    const parts = path.split("/");
    return isInHome(settings, path) && !isFromOthers(settings, path)
      ? parts.map((_part, index) => parts.slice(0, index + 1).join("/"))
      : [];
  });
  for (const path of new Set(names)) {
    const word = bannedWord(basename(path), settings.wordsBannedInNames);
    if (word) {
      report.refuse(
        path,
        `has "${word}" in its name, which hides two jobs or none`,
        "Name it after the one thing it does",
      );
    }
  }
}
