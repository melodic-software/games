import { createJsonlAuditSink, type JsonlAuditSink } from "../adapters/audit/jsonl.ts";
import type { SystemClock } from "../adapters/clock/system.ts";
import { createWindowsAcl, type WindowsAcl } from "../adapters/secret/windows-acl.ts";
import { createJsonlStatsSink, type JsonlStatsSink } from "../adapters/stats/jsonl.ts";
import { SECRET_CACHE_ACL_TIMEOUT_MS } from "../kernel/config/defaults.ts";
import type { SqlServerConfig } from "../kernel/config/types.ts";
import { formatEvent } from "../kernel/session/session.ts";
import { conforming } from "./helper-dir.ts";

export interface ProtectHooks {
  readonly protectDirectory?: ((dir: string) => Promise<void>) | undefined;
  readonly protectFile?: ((file: string) => Promise<void>) | undefined;
}

export function buildProtectHooks({
  ownerOnly,
  env,
}: {
  readonly ownerOnly?: WindowsAcl | undefined;
  readonly env: Readonly<Record<string, string | undefined>>;
}): ProtectHooks {
  let acl = ownerOnly;
  const aclOf = (): WindowsAcl => {
    if (acl === undefined) {
      acl = createWindowsAcl({ env, timeoutMs: SECRET_CACHE_ACL_TIMEOUT_MS });
    }
    return acl;
  };
  if (ownerOnly === undefined && process.platform !== "win32") {
    return {};
  }
  return {
    protectDirectory: async (dir) => aclOf().protectDirectory(dir),
    protectFile: async (file) => aclOf().protectFile(file),
  };
}

export interface SinkRegistry {
  auditFor(config: SqlServerConfig): JsonlAuditSink | undefined;
  statsFor(config: SqlServerConfig): JsonlStatsSink | undefined;
  closeStats(): Promise<void>;
}

export function createSinkRegistry({
  projectDir,
  clock,
  redact,
  protect,
  writeLine,
}: {
  readonly projectDir: string;
  readonly clock: SystemClock;
  readonly redact: (text: string) => string;
  readonly protect: ProtectHooks;
  readonly writeLine: (line: string) => void;
}): SinkRegistry {
  const audits = new Map<string, JsonlAuditSink>();
  const statsSinks = new Map<string, JsonlStatsSink>();
  const auditRetention = new Map<string, number | undefined>();
  const sinkFor = <T>(
    sinks: Map<string, T>,
    dir: string | undefined,
    make: (dir: string) => T,
  ): T | undefined => {
    if (dir === undefined) {
      return undefined;
    }
    let sink = sinks.get(dir);
    if (sink === undefined) {
      sink = make(dir);
      sinks.set(dir, sink);
    }
    return sink;
  };
  const auditFor = (config: SqlServerConfig): JsonlAuditSink | undefined => {
    const dir = config.audit?.dir;
    if (dir === undefined) {
      return undefined;
    }
    auditRetention.set(dir, config.audit?.beforeImageRetentionDays);
    return sinkFor(audits, dir, () =>
      conforming(
        "audit",
        createJsonlAuditSink({
          dir,
          pid: process.pid,
          now: () => clock.now(),
          refuseInside: [projectDir],
          redact,
          retentionDays: () => auditRetention.get(dir),
          ...protect,
        }),
      ),
    );
  };
  const statsFor = (config: SqlServerConfig): JsonlStatsSink | undefined =>
    sinkFor(statsSinks, config.stats?.dir, (dir) =>
      conforming(
        "stats",
        createJsonlStatsSink({
          dir,
          pid: process.pid,
          now: () => clock.now(),
          refuseInside: [projectDir],
          ...protect,
          onError: (error) => writeLine(formatEvent({ event: "stats-not-written", error })),
        }),
      ),
    );
  const closeStats = async (): Promise<void> => {
    await Promise.all([...statsSinks.values()].map((sink) => sink.close()));
  };
  return { auditFor, statsFor, closeStats };
}

export async function reportUnresolved(
  audit: JsonlAuditSink | undefined,
  writeLine: (line: string) => void,
): Promise<void> {
  if (audit?.unresolved === undefined) {
    return;
  }
  try {
    const { records, corruptLines } = await audit.unresolved();
    for (const { environment, id, time } of records) {
      writeLine(formatEvent({ event: "audit-unresolved", environment, id, time }));
    }
    if (corruptLines > 0) {
      writeLine(formatEvent({ event: "audit-corrupt-lines", count: corruptLines }));
    }
  } catch (error: unknown) {
    writeLine(formatEvent({ event: "audit-scan-failed", error }));
  }
}

export async function pruneBeforeImagesOnStart(
  audit: JsonlAuditSink | undefined,
  writeLine: (line: string) => void,
): Promise<void> {
  if (audit?.pruneBeforeImages === undefined) {
    return;
  }
  try {
    const { removed } = await audit.pruneBeforeImages();
    if (removed > 0) {
      writeLine(formatEvent({ event: "audit-before-images-pruned", removed }));
    }
  } catch (error: unknown) {
    writeLine(formatEvent({ event: "audit-before-image-prune-failed", error }));
  }
}
