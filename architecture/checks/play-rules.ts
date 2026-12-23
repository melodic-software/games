import type { PlayRule } from "../engine.ts";
import type { Report } from "../report.ts";
import { filesIn, lineOf, matches, type Repository, readText } from "../repository.ts";

/** Rules must give the same run for the same seed, on every computer. */
export function checkPlayRules(repository: Repository, report: Report): void {
  for (const { folder, engine } of repository.homes) {
    const patterns = engine?.rules.flatMap((rule) => rule.files) ?? [];
    const own = filesIn(repository, folder).map((path) => path.slice(folder.length + 1));
    if (engine && !own.some((path) => matches(path, patterns))) {
      report.cannotCheck(
        folder,
        patterns[0]
          ? `Whether the same run can be repeated. No file is marked as rules, such as ${patterns[0]}`
          : "Whether the same run can be repeated. Nothing here knows which files hold its rules",
      );
    }
    for (const rule of engine?.rules ?? []) {
      const files = filesIn(repository, folder).filter((path) =>
        matches(path.slice(folder.length + 1), rule.files),
      );
      for (const path of files) {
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

const withoutComments = (text: string, comments: string | undefined): string =>
  comments
    ? text.replace(new RegExp(comments, "g"), (comment) => comment.replace(/[^\n]/g, " "))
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
