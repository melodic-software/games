import { lstatSync } from "node:fs";
import { basename, join } from "node:path";

import layout from "../layout.json" with { type: "json" };
import type { Report } from "../report.ts";
import { homeFolders, isOthersCode, matches, type Repository } from "../repository.ts";

const manifests: Record<string, string> = {
  experiments: "experiment.json",
  games: "game.json",
  libraries: "module.json",
  tools: "module.json",
};
const folderOfTheChecks = "tools/repository-checks";

export function checkLayout(repository: Repository, report: Report): void {
  checkRoot(repository, report);
  checkFolders(repository, report);
  checkStrayProjects(repository, report);
  checkCapitals(repository, report);
  checkNames(repository, report);
  for (const path of repository.files) {
    if (!lstatSync(join(repository.root, path)).isFile()) {
      report.refuse(
        path,
        "is a link or another repository, and the checks cannot look behind it",
        "Copy the files in, or use a released package",
      );
    }
  }
}

function checkRoot({ files, everyoneCanRead }: Repository, report: Report): void {
  const top = new Set(
    files.filter((path) => path.includes("/")).map((path) => path.split("/")[0] ?? ""),
  );
  for (const folder of top) {
    if (!layout.rootFolders.includes(folder)) {
      report.refuse(
        `${folder}/`,
        `is not a folder this repository knows. Known: ${layout.rootFolders.join(", ")}`,
        "Move it into a game, an experiment, a library or a tool. A new top folder needs a line in tools/repository-checks/layout.json",
      );
    }
  }
  const loose = files.filter((path) => !path.includes("/") && !matches(path, layout.rootFiles));
  for (const path of everyoneCanRead ? loose : []) {
    report.refuse(
      path,
      "lies loose at the top, where everybody sees it first. Private notes end up there by accident",
      "Move it into the folder that uses it, or into docs/. If it is private, keep it outside this repository",
    );
  }
}

function checkFolders({ files }: Repository, report: Report): void {
  for (const [home, manifest] of Object.entries(manifests)) {
    const inside = files
      .filter((path) => path.startsWith(`${home}/`))
      .map((path) => path.split("/"));
    for (const folder of new Set(
      inside.filter((parts) => parts.length > 2).map((parts) => parts[1]),
    )) {
      const isPickedFromList = `${home}/${folder}` !== folderOfTheChecks;
      if (isPickedFromList && !files.includes(`${home}/${folder}/${manifest}`)) {
        report.refuse(
          `${home}/${folder}/`,
          `has no ${manifest}, so nothing says what it is`,
          `Add ${manifest}, as the schema in ${home}/ explains. If only an engine left files there when you changed branches, delete the folder`,
        );
      }
    }
    for (const [, name = ""] of inside.filter((parts) => parts.length === 2)) {
      if (name !== "README.md" && !name.endsWith(".schema.json")) {
        report.refuse(
          `${home}/${name}`,
          "belongs to no folder",
          `Move it into the folder in ${home}/ that uses it`,
        );
      }
    }
  }
}

/** A project outside its place would be public, and no check would open it or ask whether it may be sold. */
function checkStrayProjects({ files, engines }: Repository, report: Report): void {
  const places = [...Object.values(homeFolders), /^(?:libraries|tools)\/[^/]+\/[^/]+(?=\/)/];
  const projects = [...engines.values()]
    .filter(({ project }) => project.provesEngine)
    .map(({ project }) => `**/${project.file}`);
  for (const path of files) {
    const isStray = !places.some((place) => place.test(path));
    if (isStray && matches(path, ["**/game.json", "**/experiment.json", ...projects])) {
      report.refuse(
        path,
        "is part of a game that lies outside games/ and experiments/, where no check looks at it",
        "Move the game to games/<name>/ or experiments/<name>/",
      );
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

export const bannedWord = (
  name: string,
  banned: readonly string[] = layout.wordsBannedInNames,
): string | undefined =>
  name
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .split(/[^a-z]+/)
    .find((word) => banned.includes(word));

/** Shared folders answer to everybody. Inside a game, only the game decides, and add-ons keep their names. */
function checkNames({ files }: Repository, report: Report): void {
  const names = files.flatMap((path) => {
    const parts = path.split("/");
    const depth = /^(games|experiments)\//.test(path) ? 2 : parts.length;
    const isOurs = /^(experiments|games|libraries|tools)\//.test(path);
    return isOurs && !isOthersCode(path)
      ? parts.slice(0, depth).map((_part, index) => parts.slice(0, index + 1).join("/"))
      : [];
  });
  for (const path of new Set(names)) {
    const word = bannedWord(basename(path));
    if (word) {
      report.refuse(
        path,
        `has "${word}" in its name, which hides two jobs or none`,
        "Name it after the one thing it does",
      );
    }
  }
}
