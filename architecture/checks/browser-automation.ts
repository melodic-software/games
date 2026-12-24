import { dirname } from "node:path";

import { hostBrowserProfilePattern } from "../browser-isolation.ts";
import type { Report } from "../report.ts";
import { isText, matches, type Repository, readText } from "../repository.ts";

const scriptFile = /\.(?:[cm]?[tj]sx?|sh|bash|zsh|ps1|py)$/i;
const hashCommentScript = /\.(?:sh|bash|zsh|ps1|py)$/i;
const shellScriptFile = /\.(?:sh|bash|zsh|ps1)$/i;
const nonProductionScript = /(?:^|\/)fixtures\/|\.(?:test|spec)\.[cm]?[tj]sx?$/i;
const skippedFiles = [
  "architecture/browser-isolation.ts",
  "architecture/checks/browser-automation.ts",
  "architecture/*.test.ts",
];
const driverLaunchPattern = /\.launch(?:PersistentContext|Server)?\s*\(|\bconnectOverCDP\s*\(/;
const browserBinaryToken =
  /(?<![A-Za-z0-9_-])(?:google-chrome|chromium(?:-browser)?|chrome\.exe|msedge(?:\.exe)?)(?![A-Za-z0-9_-])/i;
const processSpawnPattern =
  /\b(?:spawn|spawnSync|execFile|execFileSync|exec|execSync|subprocess\.(?:run|Popen|call|check_call))\s*\(/g;
const ownsPagePattern = /\.(?:newPage|newContext|launchPersistentContext)\s*\(/;
const prePageHookPattern =
  /\b(?:addInitScript|evaluateOnNewDocument|addScriptToEvaluateOnNewDocument)\b/;
const pointerLockStubPattern =
  /\bpointerLockGuardScript\b|\brequestPointerLock\s*=(?!=)|Object\.defineProperty\s*\([^;]*?["'`]requestPointerLock["'`]/;
const helperLaunchOptionsPattern = /\bbrowserLaunchOptions\s*\(/;
const tempDirCreatorPattern =
  /\b(?:mkdtemp|mkdtempSync|createIsolatedProfileDir|TemporaryDirectory)\b|\bmktemp\s+-d\b/;

interface PackageGuardState {
  readonly hasStub: boolean;
  readonly hasHook: boolean;
}

interface BrowserScript {
  readonly path: string;
  readonly code: string;
  readonly usesBinary: boolean;
  readonly pkgGuard: PackageGuardState | undefined;
}

/** Automated browser scripts must run headless, isolated from host profiles, with pointer lock stubbed. */
export function checkBrowserAutomation(repository: Repository, report: Report): void {
  const packageRoots = collectPackageRoots(repository.files);
  const codeByPath = readScriptCodes(repository);
  const guardByPackage = indexPackageGuards(codeByPath, packageRoots);

  for (const [path, code] of codeByPath) {
    const usesDriver = driverLaunchPattern.test(code);
    const usesBinary = !usesDriver && isDirectBrowserBinaryLaunch(path, code);
    if (!usesDriver && !usesBinary) {
      continue;
    }
    const pkgGuard = guardByPackage.get(findPackageRoot(path, packageRoots));
    const script: BrowserScript = { path, code, usesBinary, pkgGuard };
    checkHeadless(script, report);
    checkProfileIsolation(script, report);
    checkPointerLockGuard(script, report);
  }
}

function collectPackageRoots(files: readonly string[]): Set<string> {
  const roots = new Set<string>();
  for (const path of files) {
    if (path.endsWith("/package.json")) {
      roots.add(dirname(path));
    }
  }
  return roots;
}

function findPackageRoot(path: string, packageRoots: ReadonlySet<string>): string {
  let current = dirname(path);
  while (current !== "." && current !== "/") {
    if (packageRoots.has(current)) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return dirname(path);
}

function readScriptCodes(repository: Repository): Map<string, string> {
  const codes = new Map<string, string>();
  for (const path of repository.files) {
    if (!scriptFile.test(path) || matches(path, skippedFiles) || !isText(repository.root, path)) {
      continue;
    }
    codes.set(path, stripComments(path, readText(repository.root, path)));
  }
  return codes;
}

function indexPackageGuards(
  codeByPath: ReadonlyMap<string, string>,
  packageRoots: ReadonlySet<string>,
): Map<string, PackageGuardState> {
  const guards = new Map<string, PackageGuardState>();
  for (const [path, code] of codeByPath) {
    if (nonProductionScript.test(path)) {
      continue;
    }
    const pkg = findPackageRoot(path, packageRoots);
    const previous = guards.get(pkg) ?? { hasStub: false, hasHook: false };
    const hasStub =
      previous.hasStub ||
      pointerLockStubPattern.test(code) ||
      helperLaunchOptionsPattern.test(code);
    const hasHook = previous.hasHook || prePageHookPattern.test(code);
    guards.set(pkg, { hasStub, hasHook });
  }
  return guards;
}

function isDirectBrowserBinaryLaunch(path: string, code: string): boolean {
  if (shellScriptFile.test(path)) {
    return browserBinaryToken.test(code);
  }
  return extractFirstCallArgs(code, processSpawnPattern).some((arg) =>
    browserBinaryToken.test(arg),
  );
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

function checkHeadless({ path, code, usesBinary }: BrowserScript, report: Report): void {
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

function checkProfileIsolation({ path, code, usesBinary }: BrowserScript, report: Report): void {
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

function checkPointerLockGuard({ path, code, pkgGuard }: BrowserScript, report: Report): void {
  const fileHasStub = pointerLockStubPattern.test(code) || helperLaunchOptionsPattern.test(code);
  const fileInstallsGuard =
    prePageHookPattern.test(code) && (fileHasStub || Boolean(pkgGuard?.hasStub));
  const delegatesToGuardedPackage =
    !ownsPagePattern.test(code) && Boolean(pkgGuard?.hasHook && pkgGuard.hasStub);
  if (!fileInstallsGuard && !delegatesToGuardedPackage) {
    report.refuse(
      path,
      "automates a browser without guarding Element.prototype.requestPointerLock",
      "Stub Element.prototype.requestPointerLock in addInitScript or evaluateOnNewDocument (or use pointerLockGuardScript from architecture/browser-isolation.ts) so automated runs cannot lock the host cursor",
    );
  }
}
