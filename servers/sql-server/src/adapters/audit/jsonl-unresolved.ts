import { join } from "node:path";

import { compareCodeUnits, isPlainObject } from "../../kernel/policy/values.ts";
import { AuditUnavailableError } from "../../kernel/ports/audit-record.ts";
import type { AuditFs } from "./jsonl-storage.ts";

const AUDIT_FILE = /^audit-.+\.jsonl$/u;

interface UnresolvedAuditRecord {
  readonly environment: string;
  readonly id: string;
  readonly time: string;
}

export interface UnresolvedScanResult {
  readonly records: UnresolvedAuditRecord[];
  readonly corruptLines: number;
}

const isString = (value: unknown): value is string => typeof value === "string";

const errorCode = (error: unknown): unknown =>
  typeof error === "object" && error !== null
    ? (error as { readonly code?: unknown }).code
    : undefined;

function parseLine(line: string): Record<string, unknown> | undefined {
  try {
    const entry: unknown = JSON.parse(line);
    return isPlainObject(entry) ? entry : undefined;
  } catch {
    return undefined;
  }
}

function recordAuditLine(
  line: string,
  pending: Map<string, UnresolvedAuditRecord>,
  closed: Set<string>,
): number {
  if (line === "") {
    return 0;
  }
  const entry = parseLine(line);
  if (
    entry?.type === "pending" &&
    isString(entry.environment) &&
    isString(entry.id) &&
    isString(entry.time)
  ) {
    pending.set(entry.id, { environment: entry.environment, id: entry.id, time: entry.time });
    return 0;
  }
  if (entry?.type === "outcome" && isString(entry.pendingId)) {
    closed.add(entry.pendingId);
    return 0;
  }
  return entry === undefined || entry.type === "pending" || entry.type === "outcome" ? 1 : 0;
}

export async function scanUnresolved(
  fs: Pick<AuditFs, "readdir" | "readFile">,
  dir: string,
  home: string,
): Promise<UnresolvedScanResult> {
  const readFailed = (error: unknown): never => {
    throw new AuditUnavailableError("read failed", dir, { cause: error });
  };
  const names = await fs
    .readdir(home)
    .catch(async (error: unknown) => {
      if (errorCode(error) !== "ENOENT") {
        throw error;
      }
      await fs.readdir(dir);
      return [] as string[];
    })
    .catch(readFailed);
  const pending = new Map<string, UnresolvedAuditRecord>();
  const closed = new Set<string>();
  let corruptLines = 0;
  const auditFiles = names.filter((name) => AUDIT_FILE.test(name)).sort(compareCodeUnits);
  for (const name of auditFiles) {
    const text = await fs.readFile(join(home, name), "utf8").catch(readFailed);
    for (const line of text.split("\n")) {
      corruptLines += recordAuditLine(line, pending, closed);
    }
  }
  return { records: [...pending.values()].filter(({ id }) => !closed.has(id)), corruptLines };
}
