import { lstat, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PORTS } from "../kernel/ports/ports.ts";

export type PortName = keyof typeof PORTS;

export function conforming<T extends object>(port: PortName, adapter: T): T {
  const record = adapter as Record<string, unknown>;
  for (const method of PORTS[port]) {
    if (typeof record[method] !== "function") {
      throw new TypeError(`the ${port} adapter has no ${method} method`);
    }
  }
  return adapter;
}

interface HelperDirStats {
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
  readonly uid: number;
  readonly mode: number;
}

interface HelperDirFs {
  lstat(path: string): Promise<HelperDirStats>;
  mkdtemp(prefix: string): Promise<string>;
  rm(
    path: string,
    options: { readonly recursive: boolean; readonly force: boolean },
  ): Promise<void>;
}

export interface HelperDirectoryOptions {
  readonly fs?: HelperDirFs | undefined;
  readonly platform?: NodeJS.Platform | undefined;
  readonly uid?: number | undefined;
  readonly root?: string | undefined;
}

export interface HelperDirectory {
  get(): Promise<string>;
  clear(): Promise<void>;
}

export function createHelperDirectory({
  fs = { lstat, mkdtemp, rm },
  platform = process.platform,
  uid = process.getuid?.(),
  root = tmpdir(),
}: HelperDirectoryOptions = {}): HelperDirectory {
  let current: string | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  const isPrivate = async (dir: string): Promise<boolean> => {
    let stat: HelperDirStats;
    try {
      stat = await fs.lstat(dir);
    } catch (error: unknown) {
      if (
        typeof error === "object" &&
        error !== null &&
        (error as { code?: unknown }).code === "ENOENT"
      ) {
        return false;
      }
      throw error;
    }
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      return false;
    }
    return platform === "win32" || (stat.uid === uid && (stat.mode & 0o777) === 0o700);
  };
  const check = async (): Promise<string> => {
    if (current !== undefined && (await isPrivate(current))) {
      return current;
    }
    current = undefined;
    const dir = await fs.mkdtemp(join(root, "sql-server-helper-"));
    if (!(await isPrivate(dir))) {
      throw new Error("the helper working directory is not private to this user");
    }
    current = dir;
    return dir;
  };
  return {
    get() {
      const result = queue.then(check);
      queue = result.catch(() => {});
      return result;
    },
    async clear() {
      await queue;
      const dir = current;
      current = undefined;
      if (dir !== undefined) {
        await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    },
  };
}
