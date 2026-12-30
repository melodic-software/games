import { type FSWatcher, watch } from "node:fs";
import { mkdir, open, stat, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ConcurrencyPolicy } from "../core/policy.ts";
import type { ThrottleLockPort } from "../core/ports.ts";

export interface ThrottleLockOptions {
  readonly lockDir?: string;
  readonly policy: ConcurrencyPolicy;
}

export function resolveLockDir(env: NodeJS.ProcessEnv = process.env): string {
  const runtimeDir = env.XDG_RUNTIME_DIR?.trim();
  if (runtimeDir) {
    return join(runtimeDir, "video-ingest-locks");
  }
  const uid = typeof process.getuid === "function" ? String(process.getuid()) : "user";
  return join(tmpdir(), `video-ingest-locks-${uid}`);
}

async function tryAcquireFile(lockPath: string, staleMs: number): Promise<boolean> {
  try {
    const handle = await open(lockPath, "wx", 0o600);
    try {
      await handle.writeFile(
        `${JSON.stringify({ pid: process.pid, acquiredAt: new Date().toISOString() })}\n`,
        "utf8",
      );
    } finally {
      await handle.close();
    }
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
      throw error;
    }
  }
  try {
    const meta = await stat(lockPath);
    if (Date.now() - meta.mtimeMs > staleMs) {
      await unlink(lockPath).catch(() => undefined);
      return tryAcquireFile(lockPath, staleMs);
    }
  } catch {
    return tryAcquireFile(lockPath, staleMs);
  }
  return false;
}

function waitForReleaseEvent(dirPath: string, maxWaitMs: number): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    let watcher: FSWatcher | undefined;
    const done = (): void => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        watcher?.close();
        resolve();
      }
    };
    const timer = setTimeout(done, maxWaitMs);
    timer.unref?.();
    try {
      watcher = watch(dirPath, done);
      watcher.on("error", done);
    } catch {
      // Why: directory watch can fail on some filesystems; the bounded backoff timer still wakes us.
    }
  });
}

export function createThrottleLock(options: ThrottleLockOptions): ThrottleLockPort {
  const baseDir = options.lockDir ?? resolveLockDir();
  const { maxAcquireSlots, lockStaleMs, lockBackoffBaseMs, lockBackoffMaxMs, lockTimeoutMs } =
    options.policy;

  const acquireSlot = async (deadline: number, attempt: number): Promise<string> => {
    for (let slot = 0; slot < maxAcquireSlots; slot += 1) {
      const lockPath = join(baseDir, `slot-${slot}.lock`);
      if (await tryAcquireFile(lockPath, lockStaleMs)) {
        return lockPath;
      }
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error(
        `Timed out after ${lockTimeoutMs}ms waiting for an acquire slot (maxAcquireSlots=${maxAcquireSlots})`,
      );
    }
    const backoff = Math.min(lockBackoffMaxMs, lockBackoffBaseMs * 2 ** Math.min(attempt, 8));
    await waitForReleaseEvent(baseDir, Math.min(backoff, remaining));
    return acquireSlot(deadline, attempt + 1);
  };

  return {
    async withSlot<T>(task: () => Promise<T>): Promise<T> {
      await mkdir(baseDir, { recursive: true, mode: 0o700 });
      const lockPath = await acquireSlot(Date.now() + lockTimeoutMs, 0);
      try {
        return await task();
      } finally {
        await unlink(lockPath).catch(() => undefined);
      }
    },
  };
}
