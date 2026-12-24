import { readFileSync } from "node:fs";
import { join } from "node:path";

import { howToName, readPrivateWords } from "../private-words.ts";
import type { Report } from "../report.ts";
import type { Repository } from "../repository.ts";
import { askGit } from "../run.ts";
import { hasCommits, olderFiles, readOldFile } from "./history.ts";

interface Place {
  readonly where: string;
  readonly text: string;
  readonly fix: string;
}

const inHistory =
  "Do not push. Make the commits again without it, for example with: git reset --soft origin/main";

/** The report names a line of the list and never the word, because reports end up in pull requests. */
export function checkPrivateWords(repository: Repository, report: Report): void {
  if (!repository.everyoneCanRead) {
    return;
  }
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

function* placesIn({ root, files }: Repository): Generator<Place> {
  const fix = "Take it out, or call it something else";
  yield { where: "The name of a file or a folder", text: files.join("\n"), fix };
  for (const path of files) {
    yield { where: path, text: withoutZeros(readFileSync(join(root, path), "latin1")), fix };
  }
  yield {
    where: "The branch",
    text: askGit(root, "branch", "--show-current"),
    fix: "Give it another name: git branch --move <name>",
  };
  if (!hasCommits(root)) {
    return;
  }
  for (const { path, id, commit } of olderFiles(root)) {
    const where = `A file in commit ${commit.slice(0, 8)}`;
    yield { where, text: `${path}\n${withoutZeros(readOldFile(root, id))}`, fix: inHistory };
  }
  const messages = askGit(root, "log", "--format=%h %B%x00", "HEAD", "--not", "--remotes");
  for (const message of messages.split("\0").filter((one) => one.trim())) {
    const where = `The message of commit ${message.trim().split(" ")[0]}`;
    yield { where, text: message, fix: inHistory };
  }
}
