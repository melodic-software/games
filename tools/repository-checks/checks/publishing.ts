import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Forbidden } from "../engine.ts";
import layout from "../layout.json" with { type: "json" };
import forbidden from "../never-publish.json" with { type: "json" };
import type { Report } from "../report.ts";
import { filesIn, isBinary, matches, type Repository, readJson } from "../repository.ts";

const person = String.raw`(?!runner\b|shared\b|Public\b)\w[\w.-]*`;
const folderAcrossSystems = new RegExp(
  String.raw`\\home\\{1,2}${person}|/mnt/[a-z]/Users/${person}`,
  "i",
);
const personalFolder = new RegExp(
  String.raw`(?<![\w.])/(?:home|Users)/${person}|\\Users\\{1,2}${person}|${folderAcrossSystems.source}`,
  "i",
);
// The shared check reads these in CI, and its hook reads all text: https://github.com/melodic-software/ci-workflows/blob/main/.github/actions/check-machine-paths/action.yml
const readBySharedCheck =
  /\.(?:cs|csproj|jsonc?|jsx?|md|props|ps1|psm1|py|sh|slnx|targets|tmpl|toml|tsx?|ya?ml)$/;
const hiddenAsset = /[A-Za-z0-9+/]{600}/;
const settingsFile = /\.(?:ini|cfg|conf|toml|ya?ml|json|properties)$/;
/** Only a value with a digit counts, because games and translations use these words too. */
const password =
  /(?:password|passwd|client_?secret|secret_?key|api_?key|access_?token)["']?\s*[=:]\s*["']?(?![$<{])(?=[^\s"',]*\d)[^\s"',]{6,}/i;
const mergeMark = /^(?:<{7}|>{7}) /m;
const cameraMarks = ["Exif\0\0", "eXIf", "EXIF"];
/** How a camera announces the place, in both byte orders. magic-id: allow bytes of an Exif tag */
const placeTags = ["2588040001000000", "8825000400000001"].map((tag) =>
  Buffer.from(tag, "hex").toString("latin1"),
);
const placeInWords = /exif:GPSLatitude|\xa9xyz[\s\S]{4}[+-]\d\d/;

export const forbiddenIn = ({ engines }: Repository): Forbidden[] => [
  ...forbidden.forbidden,
  ...[...engines.values()].flatMap((engine) => engine.neverPublish ?? []),
];

export function checkPublishing(repository: Repository, report: Report): void {
  const list = forbiddenIn(repository);
  for (const path of repository.files) {
    const bytes = readFileSync(join(repository.root, path)).toString("latin1");
    const problems = [
      whatIsForbidden(path, { bytes, list }),
      whatIsPersonal(path, bytes),
      isBinary(bytes) ? undefined : whatIsHidden(repository, path, bytes),
    ];
    for (const problem of problems) {
      if (problem) {
        report.refuse(path, problem.what, problem.fix);
      }
    }
  }
  checkOthersCode(repository, report);
  if (repository.everyoneCanRead) {
    checkMayBeSold(repository, report);
  }
}

export interface Reason {
  readonly what: string;
  readonly fix: string;
}

/** Two-byte text, as some engines write it, becomes readable without its zeros. */
const readable = (bytes: string): string => bytes.replaceAll("\0", "");

export function whatIsForbidden(
  path: string,
  { bytes, list }: { bytes: string; list: Forbidden[] },
): Reason | undefined {
  const isList = /^tools\/repository-checks\/(never-publish|engines\/[^/]+\/engine)\.json$/.test(
    path,
  );
  const content = readable(bytes).toLowerCase();
  for (const { what, files = [], words = [], fix } of list) {
    const word = isList ? undefined : words.find((one) => content.includes(one.toLowerCase()));
    const patterns = files.map((pattern) => `**/${pattern}`);
    if (word || matches(path, patterns)) {
      return { what: `looks like ${what}${word ? `: it says "${word}"` : ""}`, fix };
    }
  }
  return undefined;
}

export function whatIsPersonal(path: string, bytes: string): Reason | undefined {
  const content = readable(bytes);
  const binary = isBinary(bytes);
  const folder =
    !binary && readBySharedCheck.test(path)
      ? folderAcrossSystems.exec(bytes)
      : (personalFolder.exec(bytes) ?? personalFolder.exec(content));
  if (folder) {
    return {
      what: `names a folder that exists on one computer only: ${folder[0]}`,
      fix: "Use a path inside the repository, or a setting that each computer fills in",
    };
  }
  if (settingsFile.test(path) && password.test(content)) {
    return {
      what: "sets a password or a key",
      fix: "Take it out, and let each computer hand it in. If it was ever pushed, make a new one",
    };
  }
  if (binary && saysWhere(bytes)) {
    return {
      what: "says where it was taken: cameras and phones write the place into the file",
      fix: "Take that out, for example with ImageMagick: magick <file> -strip <file>. Then record it again",
    };
  }
  return undefined;
}

const longestCameraBlock = 65_536;

function saysWhere(bytes: string): boolean {
  const starts = cameraMarks.map((mark) => bytes.indexOf(mark)).filter((start) => start >= 0);
  const cameraBlocks = starts.map((start) => bytes.slice(start, start + longestCameraBlock));
  return (
    placeInWords.test(bytes) ||
    cameraBlocks.some((block) => placeTags.some((tag) => block.includes(tag)))
  );
}

function whatIsHidden({ files }: Repository, path: string, content: string): Reason | undefined {
  if (hiddenAsset.test(content) && !files.includes(`${path}.license`)) {
    return {
      what: "holds a long run of letters, as when a picture, a sound or a font is hidden inside text",
      fix: `Save it as a file of its own, with a record beside it. If the engine needs it here, run: npm run record -- "${path}"`,
    };
  }
  if (mergeMark.test(content)) {
    return {
      what: "still holds both sides of a merge",
      fix: "Choose what to keep, and delete the lines that start with <<<<<<<, ======= and >>>>>>>",
    };
  }
  return undefined;
}

/** Code that somebody else wrote needs its license as much as a picture does. */
function checkOthersCode(repository: Repository, report: Report): void {
  for (const { folder, engine } of [...repository.homes, ...repository.pieces]) {
    const names = [...layout.foldersForCodeOthersWrote, ...(engine?.othersCode ?? [])];
    const inside = new RegExp(`^(.*/(?:${names.join("|")}))/([^/]+)`);
    const files = filesIn(repository, folder);
    const licenses = files.filter((path) => /\/(licen[cs]e|copying)[^/]*$/i.test(path));
    const parts = new Map(
      files.flatMap((path) => {
        const [part = "", parent = ""] = inside.exec(path) ?? [];
        return part && !part.endsWith(".license") ? [[part, parent] as const] : [];
      }),
    );
    for (const [part, parent] of parts) {
      const hasLicense =
        files.includes(`${part}.license`) ||
        licenses.some(
          (path) => path.startsWith(`${part}/`) || /^[^/]+$/.test(path.slice(parent.length + 1)),
        );
      if (!hasLicense) {
        report.refuse(
          part,
          "was written by somebody else, and nothing here says that it may be passed on",
          `Put its license beside it as ${part}/LICENSE or ${parent}/LICENSE. If it has none, or was bought, take it out`,
        );
      }
    }
  }
}

export const gameFile = /(^|\/)game\.json$/;

function checkMayBeSold({ root, files }: Repository, report: Report): void {
  for (const path of files.filter((one) => gameFile.test(one))) {
    if (readJson(root, path).mayBeSold) {
      report.refuse(
        path,
        "may be sold one day, and everybody can read this repository",
        "Move it to a private repository before you commit it. README.md says how",
      );
    }
  }
}
