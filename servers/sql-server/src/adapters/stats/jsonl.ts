import { constants } from "node:fs";
import * as nodeFs from "node:fs/promises";
import { join } from "node:path";

import { statsRecord } from "../../kernel/ports/stats-record.ts";
import {
  assertNotLink,
  assertOutsideRoots,
  ensurePrivateDir,
  type PathGuardFs,
  PathRefusal,
} from "../../kernel/session/path-guard.ts";

const APPEND_FLAGS =
  constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0);
const OWNER_ONLY = 0o600;
export const STATS_HOME = "sql-server";

interface StatsFs extends PathGuardFs {
  appendFile(
    path: string,
    data: string,
    options: { readonly flag: number; readonly mode: number },
  ): Promise<void>;
}

export interface JsonlStatsSinkOptions {
  readonly dir: string;
  readonly pid: number;
  readonly now: () => number;
  readonly refuseInside?: readonly string[];
  readonly fs?: StatsFs;
  readonly onError?: (error: Error) => void;
  readonly protectDirectory?: ((dir: string) => Promise<void>) | undefined;
  readonly protectFile?: ((file: string) => Promise<void>) | undefined;
}

export interface JsonlStatsSink {
  record(fields: unknown): void;
  close(): Promise<void>;
}

function errorCauseClass(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const record = error as { readonly causeClass?: unknown; readonly code?: unknown };
    if (typeof record.causeClass === "string") {
      return record.causeClass;
    }
    if (record.code === "ENOENT") {
      return "missing directory";
    }
  }
  return "write failed";
}

export function createJsonlStatsSink({
  dir,
  pid,
  now,
  refuseInside = [],
  fs = nodeFs,
  onError = () => {},
  protectDirectory,
  protectFile,
}: JsonlStatsSinkOptions): JsonlStatsSink {
  let queue = Promise.resolve();
  const home = join(dir, STATS_HOME);
  const protectedFiles = new Set<string>();
  let homeProtected = false;

  async function ownHome(): Promise<void> {
    const created = await ensurePrivateDir(fs, home);
    if (protectDirectory === undefined || (homeProtected && !created)) {
      return;
    }
    await protectDirectory(home).catch((error: unknown) => {
      throw new PathRefusal("protect failed", error);
    });
    homeProtected = true;
  }

  async function protect(file: string): Promise<void> {
    if (protectFile === undefined || protectedFiles.has(file)) {
      return;
    }
    await fs.appendFile(file, "", { flag: APPEND_FLAGS, mode: OWNER_ONLY });
    await protectFile(file).catch((error: unknown) => {
      throw new PathRefusal("protect failed", error);
    });
    protectedFiles.add(file);
  }

  async function assertWritable(file: string): Promise<void> {
    if (refuseInside.length > 0) {
      await assertOutsideRoots(fs, dir, refuseInside);
    }
    await ownHome();
    await assertNotLink(fs, file);
  }

  const report = (file: string, error: unknown): void => {
    const causeClass = errorCauseClass(error);
    try {
      onError(new Error(`stats line not written to ${file}: ${causeClass}`, { cause: error }));
    } catch {
      // Why: a throwing stats error callback must never interrupt the stats queue or caller.
    }
  };

  return {
    record(fields: unknown): void {
      let file = dir;
      try {
        const time = new Date(now()).toISOString();
        file = join(home, `stats-${time.slice(0, 10)}-${pid}.jsonl`);
        const line = `${JSON.stringify({ time, pid, ...statsRecord(fields) })}\n`;
        queue = queue
          .then(async () => {
            await assertWritable(file);
            await protect(file);
            await fs.appendFile(file, line, { flag: APPEND_FLAGS, mode: OWNER_ONLY });
          })
          .catch((error: unknown) => report(file, error));
      } catch (error: unknown) {
        report(file, error);
      }
    },
    close: (): Promise<void> => queue,
  };
}
