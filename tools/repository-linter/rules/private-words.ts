import { readFileSync } from "node:fs";
import { join } from "node:path/posix";

import { howToTakeOutOfHistory, notPushed, placeInHistory } from "../outgoing-commits.ts";
import { howToName, readPrivateWords } from "../private-words.ts";
import type { Report } from "../report.ts";
import { type Repository, selectedFiles } from "../repository.ts";
import { askGit } from "../run.ts";
import { olderFiles, readOldFile } from "./history.ts";

interface Place {
  readonly where: string;
  readonly text: string;
  readonly fix: string;
}

export function checkPrivateWords(repository: Repository, report: Report): void {
  const words = readPrivateWords(repository.root);
  if (words.kind === "none") {
    report.cannotCheck(
      "Every file",
      `Whether a name is in here that must stay private. This computer has no list of them. To use one: ${howToName}`,
    );
  } else if (words.kind === "broken") {
    report.refuse(
      "Private words",
      `could not be looked for: ${words.what}`,
      `Write one name in each line of a file, and name it: ${howToName}`,
    );
  } else {
    for (const { where, text, fix } of placesIn(repository)) {
      const line = words.lineOfWordIn(text);
      if (line) {
        report.refuse(where, `says what must stay private: line ${line} of your list`, fix);
      }
    }
  }
}

const withoutZeros = (bytes: string): string =>
  Buffer.from(bytes, "latin1").toString("utf8").replaceAll("\0", "");

function* placesIn(repository: Repository): Generator<Place> {
  const { root, outgoing } = repository;
  const files = selectedFiles(repository);
  const fix = "Take it out, or call it something else";
  yield { where: "The name of a file or a folder", text: files.join("\n"), fix };
  for (const path of files) {
    yield { where: path, text: withoutZeros(readFileSync(join(root, path), "latin1")), fix };
  }
  for (const text of outgoing.branches) {
    yield { where: "The branch", text, fix: "Give it another name: git branch --move <name>" };
  }
  for (const { path, id, commit } of olderFiles(repository)) {
    const where = placeInHistory(path, commit);
    const text = `${path}\n${withoutZeros(readOldFile(root, id))}`;
    yield { where, text, fix: howToTakeOutOfHistory };
  }
  if (outgoing.tips.length === 0) {
    return;
  }
  const messages = askGit(root, "log", "--format=%h %B%x00", ...notPushed(outgoing));
  for (const message of messages.split("\0").filter((one) => one.trim())) {
    const where = `The message of commit ${message.trim().split(" ")[0]}`;
    yield { where, text: message, fix: howToTakeOutOfHistory };
  }
}
