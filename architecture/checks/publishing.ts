import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Forbidden } from "../engine.ts";
import layout from "../layout.json" with { type: "json" };
import forbidden from "../never-publish.json" with { type: "json" };
import type { Report } from "../report.ts";
import { filesIn, isText, matches, type Repository, readJson } from "../repository.ts";

const personalFolder =
  /(?<![\w.])\/(?:home|Users)\/(?!runner\b|shared\b|Public\b)\w[\w.-]*|\\(?:home|Users)\\{1,2}(?!Public\b)\w[\w.-]*|\/mnt\/[a-z]\/\w[\w.-]*/i;
const driveFolder = /\b[A-Z]:(?:\\{1,2}|\/)[A-Za-z][\w .-]*[\\/]/;
const hiddenAsset = /[A-Za-z0-9+/]{600}/;
const settingsFile = /\.(?:ini|cfg|conf|toml|ya?ml|json|properties)$/;
/** Only a value with a digit counts, because games and translations use these words too. */
const password =
  /(?:password|passwd|client_?secret|secret_?key|api_?key|access_?token)["']?\s*[=:]\s*["']?(?![$<{])(?=[^\s"',]*\d)[^\s"',]{6,}/i;
const mergeMark = /^(?:<{7}|>{7}) /m;
const cameraMarks = ["Exif\0\0", "eXIf", "EXIF"];
/** How a camera announces the place, in both byte orders. */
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
      isText(repository.root, path) ? whatIsHidden(repository, path, bytes) : undefined,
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
  const isList = /^architecture\/(never-publish|engines\/[^/]+\/engine)\.json$/.test(path);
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
  const isBinary = bytes.slice(0, 8000).includes("\0");
  const folder = personalFolder.exec(content) ?? (isBinary ? null : driveFolder.exec(content));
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
  if (isBinary && saysWhere(bytes)) {
    return {
      what: "says where it was taken: cameras and phones write the place into the file",
      fix: "Take that out, for example with ImageMagick: magick <file> -strip <file>. Then record it again",
    };
  }
  return undefined;
}

function saysWhere(bytes: string): boolean {
  const starts = cameraMarks.map((mark) => bytes.indexOf(mark)).filter((start) => start >= 0);
  const cameraData = starts.map((start) => bytes.slice(start, start + 65_536));
  return (
    placeInWords.test(bytes) ||
    cameraData.some((data) => placeTags.some((tag) => data.includes(tag)))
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
  const { homes, pieces, engines } = repository;
  const owners = [...homes, ...pieces.map((one) => ({ ...one, engine: engines.get(one.host) }))];
  for (const { folder, engine } of owners) {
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

function checkMayBeSold({ root, files }: Repository, report: Report): void {
  for (const path of files.filter((one) => /(^|\/)game\.json$/.test(one))) {
    if (readJson(root, path).mayBeSold) {
      report.refuse(
        path,
        "may be sold one day, and everybody can read this repository",
        "Move it to a private repository before you commit it. docs/public-or-private.md says how",
      );
    }
  }
}
