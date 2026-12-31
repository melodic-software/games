import type { ChildProcessWithoutNullStreams } from "node:child_process";

import type { Browser } from "playwright-core";

export interface HeldWindow {
  readonly url: string;
  /** For the command line of the browser. */
  readonly words: readonly string[];
}

/** One profile that stays, for all programs that ask for it. */
export interface PersistentProfile {
  /** The user data directory, as this program reaches it. The browser makes it when it is not there. */
  readonly folder: string;
  /**
   * Starts a process that opens the window, or has a browser that runs on this folder open it. The
   * process passes on the messages of the Chrome DevTools Protocol, each in a line. When its input
   * ends, it closes the window, and every target that it was told in a line "+<target>". It ends
   * with 0 before the window is there where another try is no use, and says why on stderr.
   */
  readonly holdWindow: (
    window: HeldWindow,
    cleanUp: AsyncDisposableStack,
  ) => ChildProcessWithoutNullStreams;
  /** The port of this computer behind which the port of the browser is. */
  readonly reachPort: (port: string, cleanUp: AsyncDisposableStack) => Promise<number>;
}

/** A window that a person sees and works in. Its pages can take the real mouse. */
export interface BrowserForPerson {
  /** What people call this browser. */
  readonly name: string;
  /** With a temporary profile. */
  readonly open: (cleanUp: AsyncDisposableStack) => Promise<Browser>;
  /** `parent` is a folder that the person chose for the profiles of all browsers. */
  readonly persistentProfile: (parent?: string) => PersistentProfile;
}

/** What each file in browsers/ exports. Its name is the value of the setting. */
export interface BrowserAdapter {
  readonly name: string;
  /** Refuse to run in software, where people choose this browser for its real graphics. */
  readonly needsGraphicsCard: boolean;
  /** Hand over each clean-up before waiting for anything. It runs after success, failure and interruption alike. */
  readonly open: (cleanUp: AsyncDisposableStack) => Promise<Browser>;
  /** Null when the browser draws in software, or when it cannot be known. */
  readonly findGraphicsCard: (browser: Browser) => Promise<string | null>;
  /** The memory that these processes of the browser have for themselves alone. Left out where nobody can say. */
  readonly readProcessMegabytes?: (processes: readonly number[]) => Promise<number>;
  /** Only a browser of Windows has it. Everywhere else, a person gets the browser of their own computer. */
  readonly forPerson?: BrowserForPerson;
}
