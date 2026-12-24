import type { PlayRule } from "../engine.ts";
import type { Report } from "../report.ts";
import { filesMatching, lineOf, type Repository, readText } from "../repository.ts";

/** Rules must give the same run for the same seed, on every computer. */
export function checkPlayRules(repository: Repository, report: Report): void {
  for (const { folder, engine } of repository.homes) {
    if (!engine) {
      continue;
    }
    const patterns = engine.rules.flatMap((rule) => rule.files);
    if (filesMatching(repository, folder, patterns).length === 0) {
      report.cannotCheck(
        folder,
        patterns[0]
          ? `Whether the same run can be repeated. No file is marked as rules, such as ${patterns[0]}`
          : "Whether the same run can be repeated. Nothing here knows which files hold its rules",
      );
    }
    for (const rule of engine.rules) {
      for (const path of filesMatching(repository, folder, rule.files)) {
        const code = withoutComments(readText(repository.root, path), rule.comments);
        checkUses(path, { rule, code }, report);
        checkNeeds(path, { rule, code }, report);
        checkImports(path, { rule, code }, report);
      }
    }
  }
}

interface RulesFile {
  readonly rule: PlayRule;
  readonly code: string;
}

const quotedText = /"(?:\\.|[^"\\\n])*"|(?<!\w)'(?:\\.|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`/;

const javascriptPattern =
  /(?=\/)(?<=(?:[(,=:[{;?&|]|=>|(?<![\w)\]])!|\b(?:return|case|yield|default))\s*)\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\//;

const withoutComments = (text: string, comments: string | undefined): string =>
  comments
    ? text.replace(
        new RegExp(`(${quotedText.source}|${javascriptPattern.source})|${comments}`, "g"),
        (match, kept) => (kept ? match : match.replace(/[^\n]/g, " ")),
      )
    : text;

function checkUses(path: string, { rule, code }: RulesFile, report: Report): void {
  for (const { pattern, because } of rule.mayNotUse ?? []) {
    const found = new RegExp(pattern).exec(code);
    if (found) {
      report.refuse(
        `${path}:${lineOf(code, found.index)}`,
        `uses "${found[0].trim()}" inside the rules of a game`,
        because,
      );
    }
  }
}

function checkNeeds(path: string, { rule, code }: RulesFile, report: Report): void {
  for (const { pattern, because } of rule.mustHave ?? []) {
    if (!new RegExp(pattern, "m").test(code)) {
      report.refuse(
        path,
        "is part of the rules of a game, and lacks something all rules need",
        because,
      );
    }
  }
}

function checkImports(path: string, { rule, code }: RulesFile, report: Report): void {
  if (!rule.imports) {
    return;
  }
  const allowed = new RegExp(rule.imports.allowed);
  for (const found of code.matchAll(new RegExp(rule.imports.pattern, "g"))) {
    if (!allowed.test(found[1] ?? "")) {
      report.refuse(
        `${path}:${lineOf(code, found.index)}`,
        `brings "${found[1]}" into the rules of a game`,
        "Rules use only other rules files and plain data. Move pictures, sound and time outside, and hand their values in",
      );
    }
  }
}
