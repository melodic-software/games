import type { EnvironmentConfig, SqlServerConfig } from "./config.ts";
import {
  classifyNestedLeaf,
  classifyRoots,
  type DiffContext,
  type DiffDirection,
  type DiffKind,
  type DirectionEntry,
  type DirectionResult,
  deepEqual,
} from "./config-diff-rules.ts";
import { isPlainRecord } from "./outcomes.ts";
import { compileAllowList, resolvedDefault } from "./patterns.ts";

const REMOVED: DirectionEntry = ["narrowing", "database-removed"];
const ADDED: DirectionEntry = ["widening", "database-added"];
const DEFAULT_MOVED: DirectionEntry = ["widening", "default-database-changed"];

const keptInOrder = (databases: readonly string[], list: readonly string[]): string[] =>
  databases.filter((item) => list.includes(item));

function movesAllowedDefault(entry: EnvironmentConfig, after: readonly string[]): boolean {
  const inForce = resolvedDefault(entry);
  if (inForce !== undefined && !compileAllowList(after)(inForce)) {
    return false;
  }
  const moved = resolvedDefault({ ...entry, databases: after });
  const removedOnly = { ...entry, databases: keptInOrder(entry.databases, after) };
  return (
    moved !== resolvedDefault(removedOnly) ||
    (inForce !== undefined && moved !== undefined && moved !== inForce)
  );
}

export function narrowedDatabases(entry: EnvironmentConfig, list: readonly string[]): string[] {
  const kept = keptInOrder(list, entry.databases);
  if (!movesAllowedDefault(entry, kept)) {
    return kept;
  }
  const inForce = resolvedDefault(entry);
  return entry.databases.filter((item) => list.includes(item) || item === inForce);
}

function classifyDatabases(
  before: readonly string[],
  after: readonly string[],
  ctx: DiffContext,
): DirectionResult {
  const envName = ctx.segments[1] ?? "";
  const entry = ctx.previous.environments[envName];
  const nextEntry = ctx.next.environments[envName];
  if (entry === undefined || nextEntry === undefined) {
    return ["widening", "widening-default"];
  }
  const lacksOneOf = (list: readonly string[]): boolean =>
    before.some((item) => !list.includes(item));
  const added = after.some((item) => !before.includes(item));
  const moved =
    movesAllowedDefault(entry, after) ||
    (!lacksOneOf(after) && resolvedDefault(entry) !== resolvedDefault(nextEntry));
  if (!added && !moved) {
    return REMOVED;
  }
  const widens = added ? ADDED : DEFAULT_MOVED;
  return lacksOneOf(narrowedDatabases(entry, after)) ? [REMOVED, widens] : widens;
}

function classifyDefaultDatabase(ctx: DiffContext): DirectionEntry {
  const envName = ctx.segments[1] ?? "";
  const prevEntry = ctx.previous.environments[envName];
  const nextEntry = ctx.next.environments[envName];
  const kept = prevEntry === undefined ? undefined : resolvedDefault(prevEntry);
  return kept !== undefined &&
    nextEntry !== undefined &&
    !compileAllowList(nextEntry.databases)(kept)
    ? ["narrowing", "default-database-removed"]
    : ["widening", "widening-default"];
}

export interface ConfigChange {
  readonly pointer: string;
  readonly kind: DiffKind;
  readonly rule: string;
}

export interface ConfigDiff {
  readonly narrowing: readonly ConfigChange[];
  readonly widening: readonly ConfigChange[];
}

export const TRIED_ALONE_RULES = new Set([
  "limit-raised",
  "write-limit-raised",
  "max-rows-raised",
  "confirm-above-raised",
  "accepted-clients-added",
  "accepted-clients-removed",
  "audit-text-changed",
]);

const LEAF_CONTAINERS = new Set([
  "",
  "/defaults",
  "/defaults/limits",
  "/defaults/read",
  "/defaults/connection",
  "/defaults/write",
  "/defaults/write/limits",
  "/defaults/audit",
  "/environments",
  "/environments/*",
  "/environments/*/limits",
  "/environments/*/read",
  "/environments/*/connection",
  "/environments/*/write",
  "/environments/*/write/limits",
  "/environments/*/audit",
  "/audit",
  "/stats",
]);

export const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
export const byPointer = (a: ConfigChange, b: ConfigChange): number =>
  byCodeUnit(a.pointer, b.pointer);
const escapeSegment = (key: string): string => key.replaceAll("~", "~0").replaceAll("/", "~1");

const TOP_LEAF_CLASSIFIERS: Readonly<
  Record<string, (before: unknown, after: unknown, ctx: DiffContext) => DirectionResult>
> = Object.freeze({
  "/environments/*": (before, after) =>
    before === undefined
      ? ["widening", "environment-added"]
      : after === undefined
        ? ["narrowing", "environment-removed"]
        : ["widening", "unclassified"],
  "/environments/*/databases": (before, after, ctx) =>
    classifyDatabases(Array.isArray(before) ? before : [], Array.isArray(after) ? after : [], ctx),
  "/environments/*/defaultDatabase": (_b, _a, ctx) => classifyDefaultDatabase(ctx),
  "/allowedProjectRoots": (_b, _a, ctx) => classifyRoots(ctx),
  "/environments/*/allowedProjectRoots": (_b, _a, ctx) => classifyRoots(ctx),
  "/environments/*/local": (before, after) =>
    after ? ["widening", "local-changed"] : before ? ["narrowing", "local-removed"] : undefined,
  "/environments/*/expect": (before) =>
    before === undefined ? ["narrowing", "expect-added"] : ["widening", "expect-changed"],
  "/environments/*/write": (_before, after) =>
    after === undefined ? ["narrowing", "write-removed"] : ["widening", "write-added"],
});

function classifyTopLeaf(
  path: string,
  before: unknown,
  after: unknown,
  ctx: DiffContext,
): DirectionResult {
  const top = TOP_LEAF_CLASSIFIERS[path];
  return top === undefined ? classifyNestedLeaf(path, before, after, ctx) : top(before, after, ctx);
}

function recordDirection(
  changes: Record<DiffDirection, ConfigChange[]>,
  pointer: string,
  kind: DiffKind,
  direction: DirectionResult,
): void {
  if (direction === undefined) {
    return;
  }
  const entries: readonly DirectionEntry[] = Array.isArray(direction[0])
    ? (direction as readonly DirectionEntry[])
    : [direction as DirectionEntry];
  for (const [side, rule] of entries) {
    changes[side].push(Object.freeze({ pointer, kind, rule }));
  }
}

function compareNodes(
  before: unknown,
  after: unknown,
  at: { readonly pointer: string; readonly path: string; readonly segments: readonly string[] },
  roots: { readonly previous: SqlServerConfig; readonly next: SqlServerConfig },
  changes: Record<DiffDirection, ConfigChange[]>,
): void {
  if (deepEqual(before, after)) {
    return;
  }
  if (LEAF_CONTAINERS.has(at.path) && isPlainRecord(before) && isPlainRecord(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort(byCodeUnit);
    for (const key of keys) {
      const childPath = at.path === "/environments" ? "/environments/*" : `${at.path}/${key}`;
      compareNodes(
        before[key],
        after[key],
        {
          pointer: `${at.pointer}/${escapeSegment(key)}`,
          path: childPath,
          segments: [...at.segments, key],
        },
        roots,
        changes,
      );
    }
    return;
  }
  const kind: DiffKind =
    before === undefined ? "added" : after === undefined ? "removed" : "changed";
  const direction = classifyTopLeaf(at.path, before, after, {
    previous: roots.previous,
    next: roots.next,
    segments: at.segments,
  });
  recordDirection(changes, at.pointer, kind, direction);
}

const holdAllDiff = (kind: DiffKind, rule: string): ConfigDiff =>
  Object.freeze({
    narrowing: Object.freeze([]),
    widening: Object.freeze([Object.freeze({ pointer: "", kind, rule })]),
  });

const FIRST_VALID_CONFIG = holdAllDiff("added", "first-valid-config");
const CLASSIFIER_ERROR = holdAllDiff("changed", "classifier-error");

export function classifyConfigDiff(
  previous: SqlServerConfig | undefined,
  next: SqlServerConfig,
): ConfigDiff {
  try {
    if (previous === undefined) {
      return FIRST_VALID_CONFIG;
    }
    const changes: Record<DiffDirection, ConfigChange[]> = {
      narrowing: [],
      widening: [],
    };
    compareNodes(
      previous,
      next,
      { pointer: "", path: "", segments: [] },
      { previous, next },
      changes,
    );
    return Object.freeze({
      narrowing: Object.freeze(changes.narrowing.sort(byPointer)),
      widening: Object.freeze(changes.widening.sort(byPointer)),
    });
  } catch {
    return CLASSIFIER_ERROR;
  }
}
