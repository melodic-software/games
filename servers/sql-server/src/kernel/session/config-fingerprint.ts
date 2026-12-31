import { createHash } from "node:crypto";

import { effectiveSettings } from "../config/defaults.ts";
import { mergeDefaults } from "../config/merge.ts";
import type { SqlServerConfig } from "../config/types.ts";
import { compareCodeUnits } from "../policy/values.ts";

const digest = (data: string | Uint8Array): string =>
  `sha256:${createHash("sha256").update(data).digest("hex")}`;

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("a config fingerprint cannot hold a non-finite number");
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (typeof value === "object") {
    const record = value as Readonly<Record<string, unknown>>;
    const members = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort(compareCodeUnits)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
    return `{${members.join(",")}}`;
  }
  throw new TypeError(`a config fingerprint cannot hold a ${typeof value}`);
}

export function fileFingerprint(bytes: Uint8Array): string {
  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError("fileFingerprint takes the bytes as read, not decoded text");
  }
  return digest(bytes);
}

export const configFingerprint = (config: unknown): string => digest(canonicalJson(config));

export function environmentFingerprint(config: SqlServerConfig, name: string): string {
  if (!Object.hasOwn(config.environments, name)) {
    throw new RangeError("the config names no such environment");
  }
  const entry = config.environments[name];
  if (entry === undefined) {
    throw new RangeError("the config names no such environment");
  }
  const merged = mergeDefaults(config.defaults, entry);
  return digest(canonicalJson({ ...entry, ...merged, effective: effectiveSettings(merged) }));
}
