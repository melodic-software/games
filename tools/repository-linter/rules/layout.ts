import { lstatSync } from "node:fs";
import { join } from "node:path/posix";

import type { Report } from "../report.ts";
import { type CodeFiles, folderOfTheLinter, matches, type Repository } from "../repository.ts";
import { foldersNamedIn, parentFoldersOf, settingsFile } from "../settings.ts";

const manifest = "module.json";

export function checkLayout(repository: Repository, report: Report): void {
  checkRoot(repository, report);
  checkFolders(repository, report);
  checkCapitals(repository, report);
  checkLinks(repository, report);
}

function checkLinks({ root, files }: CodeFiles, report: Report): void {
  for (const path of files) {
    if (!lstatSync(join(root, path)).isFile()) {
      report.refuse(
        path,
        "is a link or another repository, and the rules cannot look behind it",
        "Copy the files in, or use a released package",
      );
    }
  }
}

const withoutPattern = (workspace: string): string =>
  workspace.replace(/\/(?:[^/]*[*?{[(].*)?$/, "");

function checkRoot({ files, settings, workspaces }: Repository, report: Report): void {
  const named = [...foldersNamedIn(settings), ...workspaces.map(withoutPattern)];
  const sorted = (folders: string[]): string[] =>
    [...new Set(folders)].toSorted((one, other) => one.localeCompare(other));
  const known = sorted(named.map((folder) => folder.split("/")[0] ?? ""));
  const top = new Set(
    files.filter((path) => path.includes("/")).map((path) => path.split("/")[0] ?? ""),
  );
  for (const folder of top) {
    if (!known.includes(folder)) {
      report.refuse(
        `${folder}/`,
        `is not a folder this repository knows. Known: ${known.join(", ")}`,
        `Move it into a library or a tool. A game, an experiment or the code of one project lives in its own repository. A new top folder needs a line in "allowedDirectories" of ${settingsFile}`,
      );
    }
  }
  for (const path of files) {
    const isInKnownTop = known.includes(path.split("/")[0] ?? "") && path.includes("/");
    if (isInKnownTop && !named.some((folder) => path.startsWith(`${folder}/`))) {
      report.refuse(
        path,
        `lies in no folder that this repository knows. Known: ${sorted(named).join(", ")}`,
        "Move it into one of them",
      );
    }
  }
  const loose = files.filter(
    (path) => !path.includes("/") && !matches(path, settings.root.allowedFiles),
  );
  for (const path of loose) {
    report.refuse(
      path,
      "lies loose at the top, where everybody sees it first. Private notes end up there by accident",
      "Move it into the folder that uses it, or into docs/. If it is private, keep it outside this repository",
    );
  }
}

function checkFolders({ files, settings }: Repository, report: Report): void {
  for (const parent of parentFoldersOf(settings)) {
    const inside = files
      .filter((path) => path.startsWith(`${parent}/`))
      .map((path) => path.slice(parent.length + 1).split("/"));
    for (const folder of new Set(
      inside.filter((names) => names.length > 1).map(([name]) => name),
    )) {
      const isPickedFromList = `${parent}/${folder}` !== folderOfTheLinter;
      if (isPickedFromList && !files.includes(`${parent}/${folder}/${manifest}`)) {
        report.refuse(
          `${parent}/${folder}/`,
          `has no ${manifest}, so nothing says what it is`,
          `Add ${manifest}, as ${folderOfTheLinter}/schemas/module.schema.json explains. If only leftovers of another branch are there, delete the folder`,
        );
      }
    }
    for (const [name = ""] of inside.filter((names) => names.length === 1)) {
      if (!name.endsWith(".schema.json")) {
        report.refuse(
          `${parent}/${name}`,
          "belongs to no folder",
          `Move it into the folder in ${parent}/ that uses it`,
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
