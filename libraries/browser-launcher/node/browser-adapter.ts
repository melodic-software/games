import type { Browser } from "playwright-core";

/** A window that a person sees and works in. Its pages can take the real mouse. */
export interface BrowserForPerson {
  /** What people call this browser. */
  readonly name: string;
  readonly open: (cleanUp: AsyncDisposableStack) => Promise<Browser>;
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
