import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Host browser profile segments that automated runs must never open or mutate. */
export const hostBrowserProfilePattern =
  /(?:(?:google[\\/]+chrome|microsoft[\\/]+edge)(?: (?:beta|dev|sxs))?|chromium)[\\/]+user data|\.config[\\/]+(?:google-chrome|chromium|microsoft-edge)|application support[\\/]+(?:google[\\/]+chrome|microsoft edge|chromium)/i;

/**
 * Init script injected into automated browser pages so a game's requestPointerLock()
 * call cannot trap the host desktop cursor during headless capture or test runs.
 */
export const pointerLockGuardScript = `(() => {
  const noop = () => Promise.resolve();
  if (typeof Element !== "undefined" && Element.prototype) {
    Object.defineProperty(Element.prototype, "requestPointerLock", {
      configurable: true,
      writable: true,
      value: noop,
    });
  }
  if (typeof Document !== "undefined" && Document.prototype) {
    Object.defineProperty(Document.prototype, "exitPointerLock", {
      configurable: true,
      writable: true,
      value: () => {},
    });
    const descriptor = Object.getOwnPropertyDescriptor(Document.prototype, "pointerLockElement");
    if (!descriptor || descriptor.configurable) {
      Object.defineProperty(Document.prototype, "pointerLockElement", {
        configurable: true,
        get: () => null,
      });
    }
  }
})();`;

export interface IsolatedProfile {
  readonly dir: string;
  readonly cleanup: () => void;
}

export interface BrowserLaunchOptions {
  readonly headless: true;
  readonly args: readonly string[];
  readonly initScript: string;
}

function assertSafeProfileDir(profileDir: string): void {
  const trimmed = profileDir.trim();
  if (trimmed.length === 0) {
    throw new Error("Browser profile directory must be a non-empty path.");
  }
  if (hostBrowserProfilePattern.test(trimmed)) {
    throw new Error(
      `Refusing to use a host browser profile directory for automation: ${profileDir}`,
    );
  }
}

/** Creates an isolated per-run browser profile directory under baseDir, TMPDIR, or os.tmpdir(). */
export function createIsolatedProfileDir(baseDir?: string): IsolatedProfile {
  const parent = baseDir ?? process.env["TMPDIR"] ?? tmpdir();
  assertSafeProfileDir(parent);
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, "browser-profile-"));
  return {
    dir,
    cleanup: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Returns headless Chromium launch options pinned to an isolated user-data-dir and pointer-lock guard. */
export function browserLaunchOptions(
  profileDir: string,
  extraArgs: readonly string[] = [],
): BrowserLaunchOptions {
  assertSafeProfileDir(profileDir);
  return {
    headless: true,
    args: [
      "--headless=new",
      `--user-data-dir=${profileDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      ...extraArgs,
    ],
    initScript: pointerLockGuardScript,
  };
}
