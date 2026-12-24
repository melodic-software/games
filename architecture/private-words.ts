import { existsSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, relative } from "node:path";

import { run } from "./run.ts";

const setting = "games.privateWords";
export const howToName = `git config ${setting} <a file outside this repository>`;

/** What must never be read here, one name or phrase in each line of a file that stays on this computer. */
export type PrivateWords =
  | { readonly kind: "none" }
  | { readonly kind: "broken"; readonly what: string }
  | { readonly kind: "known"; readonly lineOfWordIn: (text: string) => number | undefined };

export function readPrivateWords(root: string): PrivateWords {
  const { output } = run("git", ["config", "--path", "--get", setting], { cwd: root });
  const path = output.trim();
  if (!path) {
    return { kind: "none" };
  }
  if (!isAbsolute(path) || !existsSync(path)) {
    return { kind: "broken", what: `${setting} names a file that is not there` };
  }
  const place = relative(realpathSync(root), realpathSync(path));
  if (!place.startsWith("..") && !isAbsolute(place)) {
    return { kind: "broken", what: "The list of private words lies inside this repository" };
  }
  const words = readFileSync(path, "utf8")
    .split(/\r?\n/)
    .flatMap((line, index) =>
      /^\s*(?:#|$)/.test(line) ? [] : [{ line: index + 1, pattern: patternOfEverySpelling(line) }],
    );
  if (words.length === 0) {
    return { kind: "broken", what: "The list of private words is empty" };
  }
  const any = new RegExp(words.map(({ pattern }) => pattern.source).join("|"), "u");
  return {
    kind: "known",
    lineOfWordIn: (text) =>
      any.test(text) ? words.find(({ pattern }) => pattern.test(text))?.line : undefined,
  };
}

function patternOfEverySpelling(line: string): RegExp {
  const words = line
    .trim()
    .split(/[\s_-]+/)
    .map(RegExp.escape);
  const start = "(?:(?<![\\p{L}\\p{N}])|(?<=\\p{Ll})(?=\\p{Lu}))";
  const end = "(?:(?![\\p{L}\\p{N}])|(?<=\\p{Ll})(?=\\p{Lu}))";
  return new RegExp(`${start}(?i:${words.join("[\\s_-]*")})${end}`, "u");
}
