import { effectiveSettings, writeSettings } from "../config/defaults.ts";
import { type MergedDefaults, mergeDefaults } from "../config/merge.ts";
import type { EnvironmentConfig, SqlServerConfig } from "../config/types.ts";
import { compileAllowList, resolvedDefault } from "./patterns.ts";
import { isPlainObject } from "./values.ts";

export const NARROWING = "narrowing" as const;
export const WIDENING = "widening" as const;

type DiffSide = typeof NARROWING | typeof WIDENING;
export type DiffDirection = readonly [DiffSide, string];
export type DiffRuleResult = DiffDirection | readonly DiffDirection[] | undefined;

export interface DiffContext {
  readonly previous: SqlServerConfig;
  readonly next: SqlServerConfig;
  readonly segments: readonly string[];
}

export type DiffRule = (before: unknown, after: unknown, context: DiffContext) => DiffRuleResult;

export interface ConfigChange {
  readonly pointer: string;
  readonly kind: "added" | "removed" | "changed";
  readonly rule: string;
}

export interface ConfigDiff {
  readonly narrowing: readonly ConfigChange[];
  readonly widening: readonly ConfigChange[];
}

export const LEAVES: Readonly<{ readonly leaves: true }> = Object.freeze({ leaves: true });

export const LIMIT_KEYS = [
  "requestTimeoutMs",
  "wallClockMs",
  "lockTimeoutMs",
  "rowCap",
  "maxStatementChars",
] as const;

export const WRITE_LIMIT_KEYS = ["requestTimeoutMs", "lockTimeoutMs", "wallClockMs"] as const;

type LimitKey = (typeof LIMIT_KEYS)[number];
type WriteLimitKey = (typeof WRITE_LIMIT_KEYS)[number];

const ceiling = (value: number | undefined): number => value ?? Number.POSITIVE_INFINITY;

export const widening =
  (rule: string): DiffRule =>
  () => [WIDENING, rule];

export const BY_DEFAULT: DiffRule = widening("widening-default");
export const AUTH: DiffRule = widening("auth-changed");
export const ENDPOINT: DiffRule = widening("endpoint-changed");
export const READ_MODE: DiffRule = widening("read-mode-changed");

export const block =
  (added: DiffDirection, removed: DiffDirection): DiffRule =>
  (before, after) => {
    if (before === undefined) {
      return added;
    }
    if (after === undefined) {
      return removed;
    }
    return [WIDENING, "unclassified"];
  };

export const requireEnv = (
  config: SqlServerConfig,
  name: string | undefined,
): EnvironmentConfig => {
  const entry = name === undefined ? undefined : config.environments[name];
  if (entry === undefined) {
    throw new TypeError(`missing environment ${String(name)}`);
  }
  return entry;
};

export const merged = (config: SqlServerConfig, name: string): MergedDefaults =>
  mergeDefaults(config.defaults, requireEnv(config, name));

export const sharedEnvironments = ({
  previous,
  next,
}: Pick<DiffContext, "previous" | "next">): string[] =>
  Object.keys(next.environments).filter((name) => Object.hasOwn(previous.environments, name));

const effectiveLimits = (config: SqlServerConfig, name: string) => {
  const { limits, connection } = merged(config, name);
  return effectiveSettings({ limits, connection }).limits;
};

function fed({ previous, next, segments }: DiffContext, key: LimitKey): string[] {
  const shared = sharedEnvironments({ previous, next });
  if (segments[0] === "environments") {
    return shared.filter((name) => name === segments[1]);
  }
  const inherits = (config: SqlServerConfig, name: string): boolean =>
    requireEnv(config, name).limits?.[key] === undefined &&
    (segments[1] === "limits" || config.defaults?.limits?.[key] === undefined);
  return shared.filter((name) => inherits(previous, name) || inherits(next, name));
}

const writeLimits = (config: SqlServerConfig, name: string) => {
  const entry = merged(config, name);
  return entry.write === undefined ? undefined : writeSettings(entry).limits;
};

export const limit =
  (key: LimitKey): DiffRule =>
  (_before, _after, context) => {
    const readRises = (name: string): boolean =>
      ceiling(effectiveLimits(context.next, name)[key]) >
      ceiling(effectiveLimits(context.previous, name)[key]);
    const writeRises = (name: string): boolean => {
      if (!(WRITE_LIMIT_KEYS as readonly string[]).includes(key)) {
        return false;
      }
      const writeKey = key as WriteLimitKey;
      const before = writeLimits(context.previous, name);
      const after = writeLimits(context.next, name);
      return (
        before !== undefined &&
        after !== undefined &&
        ceiling(after[writeKey]) > ceiling(before[writeKey])
      );
    };
    const rises = fed(context, key).some((name) => readRises(name) || writeRises(name));
    return rises ? [WIDENING, "limit-raised"] : [NARROWING, "limit-lowered"];
  };

export const writeLimit =
  (key: WriteLimitKey): DiffRule =>
  (_before, _after, context) => {
    const { segments } = context;
    const shared = sharedEnvironments(context);
    const reached =
      segments[0] === "environments" ? shared.filter((name) => name === segments[1]) : shared;
    const of = (config: SqlServerConfig, name: string): number =>
      writeSettings(merged(config, name)).limits[key];
    const rises = reached.some(
      (name) => ceiling(of(context.next, name)) > ceiling(of(context.previous, name)),
    );
    return rises ? [WIDENING, "write-limit-raised"] : [NARROWING, "write-limit-lowered"];
  };

const REMOVED: DiffDirection = [NARROWING, "database-removed"];
const ADDED: DiffDirection = [WIDENING, "database-added"];
const DEFAULT_MOVED: DiffDirection = [WIDENING, "default-database-changed"];

const keptInOrder = (list: readonly string[], allowed: readonly string[]): string[] =>
  list.filter((item) => allowed.includes(item));

function movesAllowedDefault(entry: EnvironmentConfig, after: readonly string[]): boolean {
  const inForce = resolvedDefault(entry);
  if (inForce !== undefined && !compileAllowList(after)(inForce)) {
    return false;
  }
  const moved = resolvedDefault({ ...entry, databases: after });
  if (moved === inForce) {
    return false;
  }
  const removedOnly = { ...entry, databases: keptInOrder(entry.databases, after) };
  return moved !== resolvedDefault(removedOnly) || (inForce !== undefined && moved !== undefined);
}

export function narrowedDatabases(entry: EnvironmentConfig, list: readonly string[]): string[] {
  const kept = keptInOrder(list, entry.databases);
  if (!movesAllowedDefault(entry, kept)) {
    return kept;
  }
  const inForce = resolvedDefault(entry);
  return entry.databases.filter((item) => list.includes(item) || item === inForce);
}

export const databases: DiffRule = (beforeRaw, afterRaw, { previous, next, segments }) => {
  const before = beforeRaw as readonly string[];
  const after = afterRaw as readonly string[];
  const entry = requireEnv(previous, segments[1]);
  const lacksOneOf = (list: readonly string[]): boolean =>
    before.some((item) => !list.includes(item));
  const added = after.some((item) => !before.includes(item));
  const moved =
    movesAllowedDefault(entry, after) ||
    (!lacksOneOf(after) &&
      resolvedDefault(entry) !== resolvedDefault(requireEnv(next, segments[1])));
  if (!added && !moved) {
    return REMOVED;
  }
  const widens = added ? ADDED : DEFAULT_MOVED;
  return lacksOneOf(narrowedDatabases(entry, after)) ? [REMOVED, widens] : widens;
};

export const defaultDatabase: DiffRule = (_before, _after, { previous, next, segments }) => {
  const kept = resolvedDefault(requireEnv(previous, segments[1]));
  const list = requireEnv(next, segments[1]).databases;
  return kept !== undefined && !compileAllowList(list)(kept)
    ? [NARROWING, "default-database-removed"]
    : [WIDENING, "widening-default"];
};

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  }
  if (!isPlainObject(a) || !isPlainObject(b)) {
    return false;
  }
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key]))
  );
}

export const valueAt = (config: unknown, segments: readonly string[]): unknown =>
  segments.reduce<unknown>(
    (node, key) => (isPlainObject(node) && Object.hasOwn(node, key) ? node[key] : undefined),
    config,
  );
