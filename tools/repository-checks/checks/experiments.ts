import { dirname } from "node:path";

import type { Report } from "../report.ts";
import { filesIn, type Repository, readJson, sharedFolder } from "../repository.ts";

const homesOfEndings = new Map([
  ["kept as a tool", { pattern: sharedFolder, example: "libraries/wind" }],
  ["became a game", { pattern: /^(games\/|a private repository$)/, example: "games/kites" }],
]);

interface Ending {
  readonly kind: string;
  readonly movedTo?: string;
  readonly lastCommit?: string;
}

export function checkExperiments(repository: Repository, report: Report): void {
  for (const { folder } of repository.homes.filter(({ kind }) => kind === "experiment")) {
    const path = `${folder}/experiment.json`;
    const ending: Ending | undefined = readJson(repository.root, path).ending;
    if (ending) {
      checkMove(repository, { path, ending }, report);
      checkCode(repository, { path, ending }, report);
    }
  }
}

interface Record {
  readonly path: string;
  readonly ending: Ending;
}

function checkMove(repository: Repository, { path, ending }: Record, report: Report): void {
  const { kind, movedTo = "" } = ending;
  const home = homesOfEndings.get(kind);
  if (!home) {
    return;
  }
  if (!home.pattern.test(movedTo)) {
    report.refuse(
      path,
      `ended as "${kind}" and does not say where it lives now`,
      `Add "movedTo", such as "${home.example}". Never name a private game here: write "a private repository"`,
    );
  } else if (movedTo !== "a private repository" && filesIn(repository, movedTo).length === 0) {
    report.refuse(
      path,
      `says it moved to ${movedTo}, which does not exist`,
      "Correct the path, or move the code there in the same change",
    );
  }
}

function checkCode(repository: Repository, { path, ending }: Record, report: Report): void {
  const { kind, lastCommit } = ending;
  const folder = dirname(path);
  const code = filesIn(repository, folder).filter((file) => file !== path);
  if (kind !== "answered" && code.length > 0) {
    report.refuse(
      folder,
      `ended as "${kind}", but ${code.length} of its files are still here`,
      `Delete them and keep only experiment.json. Write the last commit that has them in "lastCommit"`,
    );
  }
  if (code.length === 0 && !lastCommit) {
    report.refuse(
      path,
      "has no code any more and does not say where to find it",
      `Add "lastCommit": the last commit on main that still has it`,
    );
  }
}
