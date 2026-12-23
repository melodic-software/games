import { hostBrowserProfilePattern } from "../browser-isolation.ts";
import type { Report } from "../report.ts";
import { isText, matches, type Repository, readText } from "../repository.ts";

const scriptFile = /\.(?:[cm]?[tj]sx?|sh|bash|zsh|ps1|py)$/i;
const skippedFiles = [
  "architecture/browser-isolation.ts",
  "architecture/checks/browser-automation.ts",
  "architecture/*.test.ts",
];
const driverPattern =
  /\b(?:playwright|puppeteer)\b|\.launchPersistentContext\s*\(|\b(?:chromium|firefox|webkit)\.launch\s*\(/i;
const directBrowserBinary =
  /\b(?:google-chrome|chromium(?:-browser)?|chrome\.exe|msedge(?:\.exe)?)\b/i;
const fixedPersistentProfile = /\.launchPersistentContext\s*\(\s*["'`][^"'`]+["'`]/;
const pointerLockGuard = /\b(?:requestPointerLock|pointerLockGuardScript|browserLaunchOptions)\b/;

/** Automated browser scripts must run headless, isolated from host profiles, with pointer lock stubbed. */
export function checkBrowserAutomation(repository: Repository, report: Report): void {
  for (const path of repository.files) {
    if (!scriptFile.test(path) || matches(path, skippedFiles) || !isText(repository.root, path)) {
      continue;
    }
    const text = readText(repository.root, path);
    const usesDriver = driverPattern.test(text);
    const usesBinary = !usesDriver && directBrowserBinary.test(text);
    if (!usesDriver && !usesBinary) {
      continue;
    }
    checkHeadless(path, text, usesBinary, report);
    checkProfileIsolation(path, text, usesBinary, report);
    checkPointerLockGuard(path, text, report);
  }
}

function checkHeadless(path: string, text: string, usesBinary: boolean, report: Report): void {
  if (/\bheadless\s*:\s*false\b/.test(text)) {
    report.refuse(
      path,
      "launches a visible browser window by default (headless: false)",
      "Keep headless: true by default, or gate headed mode behind an explicit opt-in flag",
    );
  }
  if (usesBinary && !/--headless\b/i.test(text)) {
    report.refuse(
      path,
      "launches a browser binary without --headless",
      "Pass --headless=new (or use browserLaunchOptions from architecture/browser-isolation.ts) so automated runs stay headless",
    );
  }
}

function checkProfileIsolation(
  path: string,
  text: string,
  usesBinary: boolean,
  report: Report,
): void {
  if (hostBrowserProfilePattern.test(text)) {
    report.refuse(
      path,
      "points browser automation at a host browser profile",
      "Create a per-run temporary user-data directory under TMPDIR or .work/ instead of a host profile",
    );
  }
  if (usesBinary && !/--user-data-dir\b/i.test(text)) {
    report.refuse(
      path,
      "launches a browser binary without an isolated --user-data-dir",
      "Pass --user-data-dir pointing to a per-run temporary directory under TMPDIR or .work/",
    );
  }
  if (fixedPersistentProfile.test(text)) {
    report.refuse(
      path,
      "passes a fixed folder to launchPersistentContext instead of a per-run temp directory",
      "Create a fresh per-run temp folder with mkdtempSync (respecting TMPDIR or .work/) and remove it on exit",
    );
  }
}

function checkPointerLockGuard(path: string, text: string, report: Report): void {
  if (!pointerLockGuard.test(text)) {
    report.refuse(
      path,
      "automates a browser without guarding Element.prototype.requestPointerLock",
      "Stub Element.prototype.requestPointerLock in addInitScript or evaluateOnNewDocument (or use pointerLockGuardScript from architecture/browser-isolation.ts) so automated runs cannot lock the host cursor",
    );
  }
}
