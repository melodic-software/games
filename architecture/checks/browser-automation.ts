import { hostBrowserProfilePattern } from "../browser-isolation.ts";
import type { Report } from "../report.ts";
import { isText, matches, type Repository, readText } from "../repository.ts";

const scriptFile = /\.(?:[cm]?[tj]sx?|sh|bash|zsh|ps1|py)$/i;
const hashCommentScript = /\.(?:sh|bash|zsh|ps1|py)$/i;
const skippedFiles = [
  "architecture/browser-isolation.ts",
  "architecture/checks/browser-automation.ts",
  "architecture/*.test.ts",
];
const driverPattern =
  /\b(?:playwright|puppeteer)\b|\.launchPersistentContext\s*\(|\b(?:chromium|firefox|webkit)\.launch\s*\(/i;
const directBrowserBinary =
  /\b(?:google-chrome|chromium(?:-browser)?|chrome\.exe|msedge(?:\.exe)?)\b/i;
const prePageHookPattern =
  /\b(?:addInitScript|evaluateOnNewDocument|addScriptToEvaluateOnNewDocument)\b/;
const pointerLockStubPattern =
  /\bpointerLockGuardScript\b|\brequestPointerLock\s*=(?!=)|Object\.defineProperty\s*\([^;]*?["'`]requestPointerLock["'`]/;
const helperLaunchOptionsPattern = /\bbrowserLaunchOptions\s*\(/;
const tempDirCreatorPattern =
  /\b(?:mkdtemp|mkdtempSync|createIsolatedProfileDir|TemporaryDirectory)\b|\bmktemp\s+-d\b/;

/** Automated browser scripts must run headless, isolated from host profiles, with pointer lock stubbed. */
export function checkBrowserAutomation(repository: Repository, report: Report): void {
  for (const path of repository.files) {
    if (!scriptFile.test(path) || matches(path, skippedFiles) || !isText(repository.root, path)) {
      continue;
    }
    const code = stripComments(path, readText(repository.root, path));
    const usesDriver = driverPattern.test(code);
    const usesBinary = !usesDriver && directBrowserBinary.test(code);
    if (!usesDriver && !usesBinary) {
      continue;
    }
    checkHeadless(path, code, usesBinary, report);
    checkProfileIsolation(path, code, usesBinary, report);
    checkPointerLockGuard(path, code, report);
  }
}

function stripComments(path: string, text: string): string {
  if (hashCommentScript.test(path)) {
    return text.replace(/("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|#[^\n]*/g, (match, quoted) =>
      quoted ? match : "",
    );
  }
  return text.replace(
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (match, quoted) => (quoted ? match : ""),
  );
}

function checkHeadless(path: string, code: string, usesBinary: boolean, report: Report): void {
  if (/\bheadless\s*:\s*false\b/.test(code)) {
    report.refuse(
      path,
      "launches a visible browser window by default (headless: false)",
      "Keep headless: true by default, or gate headed mode behind an explicit opt-in flag",
    );
  }
  if (usesBinary && !/--headless\b/i.test(code)) {
    report.refuse(
      path,
      "launches a browser binary without --headless",
      "Pass --headless=new (or use browserLaunchOptions from architecture/browser-isolation.ts) so automated runs stay headless",
    );
  }
}

function skipQuotedString(code: string, start: number): number {
  const quote = code[start];
  for (let index = start + 1; index < code.length; index += 1) {
    if (code[index] === "\\") {
      index += 1;
    } else if (code[index] === quote) {
      return index;
    }
  }
  return code.length - 1;
}

const quoteChars = new Set(['"', "'", "`"]);
const openBrackets = new Set(["(", "[", "{"]);
const closeBrackets = new Set([")", "]", "}"]);

function findFirstArgEnd(code: string, start: number): number {
  let depth = 1;
  for (let index = start; index < code.length; index += 1) {
    const char = code[index] ?? "";
    if (quoteChars.has(char)) {
      index = skipQuotedString(code, index);
    } else if (openBrackets.has(char)) {
      depth += 1;
    } else if (closeBrackets.has(char)) {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    } else if (char === "," && depth === 1) {
      return index;
    }
  }
  return -1;
}

function extractFirstCallArgs(code: string, callPattern: RegExp): string[] {
  const args: string[] = [];
  for (const match of code.matchAll(callPattern)) {
    const start = match.index + match[0].length;
    const end = findFirstArgEnd(code, start);
    if (end !== -1) {
      args.push(code.slice(start, end).trim());
    }
  }
  return args;
}

function isTempDirBackedArg(arg: string, code: string): boolean {
  if (tempDirCreatorPattern.test(arg)) {
    return true;
  }
  const refMatch = /^([A-Za-z_$][\w$]*)(?:\.[\w$]+)?$/.exec(arg);
  if (!refMatch) {
    return false;
  }
  const ident = refMatch[1];
  const assignments: string[] = [];
  const directAssign = new RegExp(
    `(?:\\b(?:const|let|var)\\s+${ident}\\b|(?:^|[;\\n])\\s*${ident})\\s*=\\s*([^\\n;]+(?:\\n\\s+[^\\n;]+)*)`,
    "gm",
  );
  for (const match of code.matchAll(directAssign)) {
    if (match[1]) {
      assignments.push(match[1]);
    }
  }
  const destructureAssign = new RegExp(
    `\\b(?:const|let|var)\\s*\\{[^}]*\\b${ident}\\b[^}]*\\}\\s*=\\s*([^\\n;]+(?:\\n\\s+[^\\n;]+)*)`,
    "gm",
  );
  for (const match of code.matchAll(destructureAssign)) {
    if (match[1]) {
      assignments.push(match[1]);
    }
  }
  return assignments.length > 0 && assignments.every((rhs) => tempDirCreatorPattern.test(rhs));
}

function checkProfileIsolation(
  path: string,
  code: string,
  usesBinary: boolean,
  report: Report,
): void {
  if (hostBrowserProfilePattern.test(code)) {
    report.refuse(
      path,
      "points browser automation at a host browser profile",
      "Create a per-run temporary user-data directory under TMPDIR or .work/ instead of a host profile",
    );
  }
  if (usesBinary && !/--user-data-dir\b/i.test(code)) {
    report.refuse(
      path,
      "launches a browser binary without an isolated --user-data-dir",
      "Pass --user-data-dir pointing to a per-run temporary directory under TMPDIR or .work/",
    );
  }
  const persistentArgs = extractFirstCallArgs(code, /\.launchPersistentContext\s*\(/g);
  if (persistentArgs.some((arg) => !isTempDirBackedArg(arg, code))) {
    report.refuse(
      path,
      "passes a persistent profile path to launchPersistentContext without a recognized per-run temporary directory",
      "Create a fresh per-run temp folder with mkdtempSync, mkdtemp, or createIsolatedProfileDir (respecting TMPDIR or .work/) and remove it on exit",
    );
  }
}

function checkPointerLockGuard(path: string, code: string, report: Report): void {
  const hasStub =
    prePageHookPattern.test(code) &&
    (pointerLockStubPattern.test(code) || helperLaunchOptionsPattern.test(code));
  if (!hasStub) {
    report.refuse(
      path,
      "automates a browser without guarding Element.prototype.requestPointerLock",
      "Stub Element.prototype.requestPointerLock in addInitScript or evaluateOnNewDocument (or use pointerLockGuardScript from architecture/browser-isolation.ts) so automated runs cannot lock the host cursor",
    );
  }
}
