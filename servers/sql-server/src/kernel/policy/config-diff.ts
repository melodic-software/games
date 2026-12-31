import type { EnvironmentConfig, SqlServerConfig } from "../config/types.ts";
import { byPointer, classifyConfigDiff, TRIED_ALONE } from "./config-diff-classify.ts";
import {
  type ConfigChange,
  type ConfigDiff,
  narrowedDatabases,
  valueAt,
} from "./config-diff-rules.ts";
import { compileAllowList } from "./patterns.ts";
import { isPlainObject } from "./values.ts";

export { CONFIG_KEY_CLASSES, classifyConfigDiff } from "./config-diff-classify.ts";

interface ClosedEnvironment {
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

const segmentsOf = (pointer: string): string[] =>
  pointer
    .split("/")
    .slice(1)
    .map((segment) => segment.replaceAll("~1", "/").replaceAll("~0", "~"));

const CLOSE = Symbol("close the environment");

const LIST_REPLACED =
  "a config reload replaced its databases list with one that keeps no database already listed, so removing the old names would leave none";
const ENVIRONMENTS_REPLACED =
  "a config reload names no environment already served, so removing the old ones would leave none";

type NarrowingResolver = (
  value: unknown,
  parent: Record<string, unknown>,
  next: SqlServerConfig,
) => unknown;

const NARROWING_PART: Readonly<Record<string, NarrowingResolver>> = {
  "database-removed": (list, entry) => {
    const kept = narrowedDatabases(
      entry as unknown as EnvironmentConfig,
      list as readonly string[],
    );
    return kept.length === 0 ? CLOSE : kept;
  },
  "default-database-removed": (name, entry) => {
    const env = entry as unknown as EnvironmentConfig;
    return typeof name === "string" && compileAllowList(env.databases)(name) ? name : undefined;
  },
  "environment-removed": (_value, environments, next) =>
    Object.keys(next.environments).some((name) => Object.hasOwn(environments, name))
      ? undefined
      : CLOSE,
};

function withChange(
  config: SqlServerConfig,
  next: SqlServerConfig,
  { pointer, rule }: ConfigChange,
): SqlServerConfig | typeof CLOSE {
  const copy = structuredClone(config) as unknown as Record<string, unknown>;
  const segments = segmentsOf(pointer);
  let current = copy;
  const parents: Record<string, unknown>[] = [copy];
  for (const key of segments.slice(0, -1)) {
    const existing = current[key];
    const child = isPlainObject(existing) ? existing : {};
    current[key] = child;
    parents.push(child);
    current = child;
  }
  const part = NARROWING_PART[rule];
  const value =
    part === undefined ? valueAt(next, segments) : part(valueAt(next, segments), current, next);
  if (value === CLOSE) {
    return CLOSE;
  }
  const leafKey = segments.at(-1);
  if (leafKey !== undefined) {
    if (value === undefined) {
      delete current[leafKey];
    } else {
      current[leafKey] = structuredClone(value);
    }
  }
  for (let depth = segments.length - 1; depth > 0; depth -= 1) {
    const child = parents[depth];
    const parent = parents[depth - 1];
    const key = segments[depth - 1];
    if (
      child === undefined ||
      parent === undefined ||
      key === undefined ||
      Object.keys(child).length !== 0 ||
      valueAt(next, segments.slice(0, depth)) !== undefined
    ) {
      break;
    }
    delete parent[key];
  }
  return copy as unknown as SqlServerConfig;
}

const NEEDS_HELD_WIDENING =
  "applied without the widening keys held with them, each would widen access";
const NONE: readonly never[] = Object.freeze([]);

function applyNarrowingLoop(
  previous: SqlServerConfig,
  next: SqlServerConfig,
  initial: ConfigChange[],
): {
  readonly config: SqlServerConfig;
  readonly applied: ConfigChange[];
  readonly closed: Map<string, string>;
} {
  let config = previous;
  let rest = initial;
  const applied: ConfigChange[] = [];
  const closed = new Map<string, string>();
  for (let progress = true; progress; ) {
    progress = false;
    rest = rest.filter((change) => {
      const trial = withChange(config, next, change);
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
  const diff: ConfigDiff = classifyConfigDiff(previous, next);
  if (diff.widening.length === 0) {
    return Object.freeze({
      config: next,
      applied: diff.narrowing,
      widening: diff.widening,
      held: NONE,
      closed: NONE,
    });
  }
  const holdAll = (reason?: string): ReloadPlan =>
    Object.freeze({
      config: previous,
      applied: NONE,
      widening: diff.widening,
      held: diff.narrowing,
      closed: NONE,
      ...(diff.narrowing.length === 0 || reason === undefined ? {} : { reason }),
    });
  const candidates = [
    ...diff.narrowing,
    ...diff.widening.filter(({ rule }) => TRIED_ALONE.has(rule)),
  ];
  if (previous === undefined || candidates.length === 0) {
    return holdAll();
  }
  let result: ReturnType<typeof applyNarrowingLoop>;
  let problem: string | undefined;
  try {
    result = applyNarrowingLoop(previous, next, candidates);
    if (result.applied.length === 0) {
      return holdAll(NEEDS_HELD_WIDENING);
    }
    problem = validate(result.config);
  } catch {
    return holdAll("the narrowing keys could not be applied alone");
  }
  if (problem !== undefined) {
    return holdAll(`the narrowing keys applied alone do not make a valid config: ${problem}`);
  }
  const remaining = classifyConfigDiff(result.config, next);
  const closing = new Set(
    result.applied
      .filter(({ rule }) => rule === "environment-closed")
      .map(({ pointer }) => pointer),
  );
  const held = Object.freeze(remaining.narrowing.filter(({ pointer }) => !closing.has(pointer)));
  return Object.freeze({
    config: result.config,
    applied: Object.freeze(result.applied.sort(byPointer)),
    widening: remaining.widening,
    held,
    closed: Object.freeze(
      [...result.closed]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([environment, reason]) => Object.freeze({ environment, reason })),
    ),
    ...(held.length === 0 ? {} : { reason: NEEDS_HELD_WIDENING }),
  });
}
