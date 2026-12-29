import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join } from "node:path";

import { validateBytes } from "gltf-validator";

import records from "../asset-policy.json" with { type: "json" };
import layout from "../layout.json" with { type: "json" };
import type { Report } from "../report.ts";
import { isText, type Repository, readText } from "../repository.ts";

export const megabyte = 1_000_000;
const shortestAnswer = 3;
const provenanceFields = ["SPDX-FileCopyrightText", "madeWith", "madeFrom"] as const;
const placeholderAnswers = new Set([
  "unknown",
  "n/a",
  "na",
  "none",
  "tbd",
  "todo",
  "various",
  "internet",
  "web",
  "google",
  "downloaded",
  "found online",
]);
const externalUrl = /^https?:\/\//i;
const rippedProvenance =
  /\b(?:ripped|game\s+rip|extracted\s+from\s+(?:a\s+)?commercial|datamin(?:ed|ing))\b/i;
const kindOf = (path: string): string => extname(path).slice(1).toLowerCase();
export const recordOf = (path: string): string => `${path}.license`;
export const hashOf = (file: string): string =>
  createHash("sha256").update(readFileSync(file)).digest("hex");

export const afterField = ": ";
export const recordFields = {
  "SPDX-FileCopyrightText": "who made it, or who owns it",
  "SPDX-License-Identifier": "what others may do with it",
  digitalSourceType: "how it was made",
  madeWith: "the program, script or AI model, with its version",
  madeFrom: "the source file, the prompt, or the web page",
  sha256: "which exact file this is about",
};

/** Anything that is not text counts, so a kind nobody thought of cannot slip through. */
const isAsset = (root: string, path: string): boolean =>
  !path.endsWith(".license") && (records.assetFiles.includes(kindOf(path)) || !isText(root, path));

export async function checkAssets(repository: Repository, report: Report): Promise<void> {
  for (const path of repository.files) {
    checkSize(repository, path, report);
    if (isAsset(repository.root, path)) {
      checkRecord(repository, path, report);
      if (isText(repository.root, path) && !records.textAssets.includes(kindOf(path))) {
        report.refuse(
          path,
          `is named .${kindOf(path)}, but holds text: a failed download, or a pointer to a file stored elsewhere`,
          "Get the real file",
        );
      }
    } else if (
      path.endsWith(".license") &&
      !existsSync(join(repository.root, path.slice(0, -".license".length)))
    ) {
      report.refuse(
        path,
        "describes a file that is gone",
        "Delete this record too, or rename it with its file",
      );
    }
    if (["glb", "gltf"].includes(kindOf(path))) {
      await checkModel(repository, path, report);
    }
  }
}

export function sizeLimit({ homes }: Repository, path: string): number {
  const home = homes.find(({ folder }) => path.startsWith(`${folder}/`));
  return home?.game?.largestFileMegabytes ?? layout.largestFileMegabytes;
}

function checkSize(repository: Repository, path: string, report: Report): void {
  const { root } = repository;
  const limit = sizeLimit(repository, path);
  const size = statSync(join(root, path)).size / megabyte;
  if (size > limit) {
    report.refuse(
      path,
      `is ${size.toFixed(1)} MB, and the limit is ${limit} MB. Git keeps every version of it for good`,
      `Make it smaller. If it must be this big, set "largestFileMegabytes" in the game's game.json, up to 50`,
    );
  }
}

function checkRecord(
  { root, files, everyoneCanRead }: Repository,
  path: string,
  report: Report,
): void {
  const record = recordOf(path);
  const again = `Run: npm run record -- "${path}"`;
  if (!files.includes(record)) {
    report.refuse(path, "does not say who made it, from what, and what may be done with it", again);
    return;
  }
  const lines = readText(root, record)
    .split("\n")
    .map((line) => {
      const end = line.indexOf(afterField);
      return [line.slice(0, end), line.slice(end + afterField.length).trim()] as const;
    });
  const values = new Map(lines);
  const missing = Object.entries(recordFields).filter(
    ([field]) => (values.get(field) ?? "").length < shortestAnswer,
  );
  if (missing.length > 0) {
    report.refuse(
      record,
      `does not say ${missing.map(([field, meaning]) => `${meaning} (${field})`).join(", ")}`,
      again,
    );
    return;
  }
  const license = values.get("SPDX-License-Identifier") ?? "";
  if (!Object.hasOwn(records.licenses, license)) {
    report.refuse(
      path,
      `has the license "${license}", which is not on the list of what may be here: ${Object.keys(records.licenses).join(", ")}`,
      "Take it out, and write in the game's README where to get it. A license that lets everybody pass the file on can join tools/repository-checks/asset-policy.json",
    );
  }
  if (everyoneCanRead && license === "LicenseRef-Not-Chosen") {
    report.refuse(
      path,
      "uses LicenseRef-Not-Chosen, which is only for private repositories",
      `If it is ours, run: npm run record -- "${path}" --license MIT. If it is not, record its real license, or remove the file`,
    );
  }
  if (!Object.hasOwn(records.howMade, values.get("digitalSourceType") ?? "")) {
    report.refuse(
      record,
      `has an unknown digitalSourceType: "${values.get("digitalSourceType")}"`,
      `Use one of: ${Object.keys(records.howMade).join(", ")}`,
    );
  }
  if (values.get("sha256") !== hashOf(join(root, path))) {
    report.refuse(
      path,
      "has changed since its record was written",
      `${again}, and say how it was changed`,
    );
  }
  checkProvenance(path, { record, again, values }, report);
}

function checkProvenance(
  path: string,
  { record, again, values }: { record: string; again: string; values: Map<string, string> },
  report: Report,
): void {
  for (const field of provenanceFields) {
    const answer = values.get(field) ?? "";
    if (placeholderAnswers.has(answer.toLowerCase())) {
      report.refuse(
        record,
        `uses a placeholder "${answer}" for ${recordFields[field]} (${field})`,
        `${again}, naming the real maker, tool, and upstream source`,
      );
    }
  }
  const license = values.get("SPDX-License-Identifier") ?? "";
  const madeFrom = values.get("madeFrom") ?? "";
  const madeWith = values.get("madeWith") ?? "";
  if (externalUrl.test(madeFrom) && license === "LicenseRef-Not-Chosen") {
    report.refuse(
      path,
      "came from a web address, but uses LicenseRef-Not-Chosen (reserved for our own files)",
      "Record the file's real redistributable license (such as CC0-1.0, CC-BY-4.0, OFL-1.1 or MIT), or remove the file",
    );
  }
  if (rippedProvenance.test(madeFrom) || rippedProvenance.test(madeWith)) {
    report.refuse(
      path,
      "records provenance that indicates a ripped or extracted commercial asset",
      "Remove the asset and use only files from verified original makers with a clear redistributable license",
    );
  }
}

async function checkModel({ root }: Repository, path: string, report: Report): Promise<void> {
  const { issues } = await validateBytes(readFileSync(join(root, path)), {
    uri: path,
    externalResourceFunction: async (address) =>
      readFileSync(join(root, dirname(path), decodeURIComponent(address))),
  }).catch((error: unknown) => ({
    issues: {
      messages: [
        {
          code: "UNREADABLE",
          message: String(error),
          severity: 0,
          pointer: undefined,
        },
      ],
    },
  }));
  const [first, ...others] = issues.messages.filter(({ severity }) => severity === 0);
  if (first) {
    report.refuse(
      path,
      `is a broken model: ${first.message} (${first.code}${first.pointer ? ` at ${first.pointer}` : ""})${others.length > 0 ? `, and ${others.length} more` : ""}`,
      "Export it again from the program that made it",
    );
  }
  for (const { code, message } of issues.messages) {
    if (code === "UNSUPPORTED_EXTENSION") {
      report.cannotCheck(path, message.replace(/\.$/, ""));
    }
  }
}
