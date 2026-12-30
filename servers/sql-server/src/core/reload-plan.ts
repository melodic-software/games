import type { EnvironmentConfig, SqlServerConfig } from "./config.ts";
import {
  byCodeUnit,
  byPointer,
  type ConfigChange,
  classifyConfigDiff,
  narrowedDatabases,
  TRIED_ALONE_RULES,
} from "./config-diff.ts";
import { isPlainRecord } from "./outcomes.ts";
import { compileAllowList } from "./patterns.ts";

export interface ClosedEnvironment {
  readonly environment: string;
  readonly reason: string;
}

export interface ReloadPlan {
  readonly config: SqlServerConfig | undefined;
  readonly applied: readonly ConfigChange[];
  readonly widening: readonly ConfigChange[];
  readonly held: readonly ConfigChange[];
  readonly closed: readonly ClosedEnvironment[];
  readonly reason?: string;
}

const CLOSE = Symbol("close-environment");
const NONE: readonly ConfigChange[] = Object.freeze([]);
const NONE_CLOSED: readonly ClosedEnvironment[] = Object.freeze([]);
const LIST_REPLACED =
  "a config reload replaced its databases list with one that keeps no database already listed, so removing the old names would leave none";
const ENVIRONMENTS_REPLACED =
  "a config reload names no environment already served, so removing the old ones would leave none";
const NEEDS_HELD_WIDENING =
  "applied without the widening keys held with them, each would widen access";

const segmentsOf = (pointer: string): string[] =>
  pointer
    .split("/")
    .slice(1)
    .map((segment) => segment.replaceAll("~1", "/").replaceAll("~0", "~"));

function valueAt(node: unknown, segments: readonly string[]): unknown {
  let current = node;
  for (const key of segments) {
    if (!isPlainRecord(current) || !Object.hasOwn(current, key)) {
      return undefined;
    }
    current = current[key];
  }
  return current;
}

function narrowingPartValue(
  rule: string,
  nextVal: unknown,
  parent: Record<string, unknown>,
  next: SqlServerConfig,
): unknown {
  if (rule === "database-removed") {
    const entry = parent as unknown as EnvironmentConfig;
    const kept = narrowedDatabases(entry, Array.isArray(nextVal) ? (nextVal as string[]) : []);
    return kept.length === 0 ? CLOSE : kept;
  }
  if (rule === "default-database-removed") {
    const entry = parent as unknown as EnvironmentConfig;
    return typeof nextVal === "string" && compileAllowList(entry.databases)(nextVal)
      ? nextVal
      : undefined;
  }
  if (rule === "environment-removed") {
    return Object.keys(next.environments).some((name) => Object.hasOwn(parent, name))
      ? undefined
      : CLOSE;
  }
  return nextVal;
}

function ensureParentChain(
  root: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown>[] {
  const parents: Record<string, unknown>[] = [root];
  for (const key of keys) {
    const parent = parents.at(-1);
    if (parent === undefined) {
      return [];
    }
    if (!isPlainRecord(parent[key])) {
      parent[key] = {};
    }
    parents.push(parent[key] as Record<string, unknown>);
  }
  return parents;
}

function pruneEmptyParents(
  parents: readonly Record<string, unknown>[],
  segments: readonly string[],
  next: SqlServerConfig,
): void {
  for (let depth = segments.length - 1; depth > 0; depth -= 1) {
    if (
      Object.keys(parents[depth] ?? {}).length > 0 ||
      valueAt(next, segments.slice(0, depth)) !== undefined
    ) {
      break;
    }
    const prevParent = parents[depth - 1];
    const parentKey = segments[depth - 1];
    if (prevParent !== undefined && parentKey !== undefined) {
      delete prevParent[parentKey];
    }
  }
}

function applySingleChange(
  config: SqlServerConfig,
  next: SqlServerConfig,
  change: ConfigChange,
): SqlServerConfig | typeof CLOSE {
  const copy = structuredClone(config) as unknown as Record<string, unknown>;
  const segments = segmentsOf(change.pointer);
  const parents = ensureParentChain(copy, segments.slice(0, -1));
  const targetParent = parents.at(-1);
  const leafKey = segments.at(-1);
  if (targetParent === undefined || leafKey === undefined) {
    return CLOSE;
  }
  const value = narrowingPartValue(change.rule, valueAt(next, segments), targetParent, next);
  if (value === CLOSE) {
    return CLOSE;
  }
  if (value === undefined) {
    delete targetParent[leafKey];
  } else {
    targetParent[leafKey] = structuredClone(value);
  }
  pruneEmptyParents(parents, segments, next);
  return copy as unknown as SqlServerConfig;
}

function holdAllPlan(
  previous: SqlServerConfig | undefined,
  diff: ReturnType<typeof classifyConfigDiff>,
  reason?: string,
): ReloadPlan {
  return Object.freeze({
    config: previous,
    applied: NONE,
    widening: diff.widening,
    held: diff.narrowing,
    closed: NONE_CLOSED,
    ...(diff.narrowing.length === 0 || reason === undefined ? {} : { reason }),
  });
}

function applyNarrowingLoop(
  previous: SqlServerConfig,
  next: SqlServerConfig,
  candidates: readonly ConfigChange[],
): {
  readonly config: SqlServerConfig;
  readonly applied: ConfigChange[];
  readonly closed: Map<string, string>;
} {
  let config = previous;
  const applied: ConfigChange[] = [];
  const closed = new Map<string, string>();
  let rest = [...candidates];
  for (let progress = true; progress; ) {
    progress = false;
    rest = rest.filter((change) => {
      const trial = applySingleChange(config, next, change);
      if (trial === CLOSE) {
        const environment = segmentsOf(change.pointer)[1] ?? "";
        closed.set(
          environment,
          change.rule === "environment-removed" ? ENVIRONMENTS_REPLACED : LIST_REPLACED,
        );
        applied.push(
          Object.freeze({
            pointer: change.pointer,
            kind: change.kind,
            rule: "environment-closed",
          }),
        );
        return false;
      }
      const judged = classifyConfigDiff(previous, trial);
      if (judged.widening.length > 0) {
        return true;
      }
      config = trial;
      applied.push(judged.narrowing.find(({ pointer }) => pointer === change.pointer) ?? change);
      progress = true;
      return false;
    });
  }
  return { config, applied, closed };
}

export function planReload(
  previous: SqlServerConfig | undefined,
  next: SqlServerConfig,
  validate: (config: SqlServerConfig) => string | undefined,
): ReloadPlan {
  const diff = classifyConfigDiff(previous, next);
  if (diff.widening.length === 0) {
    return Object.freeze({
      config: next,
      applied: diff.narrowing,
      widening: diff.widening,
      held: NONE,
      closed: NONE_CLOSED,
    });
  }
  if (previous === undefined) {
    return holdAllPlan(previous, diff);
  }
  const candidates = [
    ...diff.narrowing,
    ...diff.widening.filter(({ rule }) => TRIED_ALONE_RULES.has(rule)),
  ];
  if (candidates.length === 0) {
    return holdAllPlan(previous, diff);
  }
  let outcome: ReturnType<typeof applyNarrowingLoop>;
  let problem: string | undefined;
  try {
    outcome = applyNarrowingLoop(previous, next, candidates);
    if (outcome.applied.length === 0) {
      return holdAllPlan(previous, diff, NEEDS_HELD_WIDENING);
    }
    problem = validate(outcome.config);
  } catch {
    return holdAllPlan(previous, diff, "the narrowing keys could not be applied alone");
  }
  if (problem !== undefined) {
    return holdAllPlan(
      previous,
      diff,
      `the narrowing keys applied alone do not make a valid config: ${problem}`,
    );
  }
  const remaining = classifyConfigDiff(outcome.config, next);
  const closing = new Set(
    outcome.applied
      .filter(({ rule }) => rule === "environment-closed")
      .map(({ pointer }) => pointer),
  );
  const held = Object.freeze(remaining.narrowing.filter(({ pointer }) => !closing.has(pointer)));
  const closed = Object.freeze(
    [...outcome.closed]
      .sort(([a], [b]) => byCodeUnit(a, b))
      .map(([environment, reason]) => Object.freeze({ environment, reason })),
  );
  return Object.freeze({
    config: outcome.config,
    applied: Object.freeze(outcome.applied.sort(byPointer)),
    widening: remaining.widening,
    held,
    closed,
    ...(held.length === 0 ? {} : { reason: NEEDS_HELD_WIDENING }),
  });
}
