import type { SqlServerConfig } from "../config/types.ts";
import { CONFIG_KEY_CLASSES, ENVIRONMENT } from "./config-diff-classes.ts";
import {
  type ConfigChange,
  type ConfigDiff,
  type DiffDirection,
  type DiffRuleResult,
  deepEqual,
  LEAVES,
  NARROWING,
  WIDENING,
} from "./config-diff-rules.ts";
import { compareCodeUnits, isPlainObject } from "./values.ts";

export { CONFIG_KEY_CLASSES, TRIED_ALONE } from "./config-diff-classes.ts";

interface WalkAt {
  readonly pointer: string;
  readonly path: string;
  readonly segments: readonly string[];
}

interface CompareContext {
  readonly previous: SqlServerConfig;
  readonly next: SqlServerConfig;
}

interface MutableChanges {
  readonly [NARROWING]: ConfigChange[];
  readonly [WIDENING]: ConfigChange[];
}

const escapeSegment = (key: string): string => key.replaceAll("~", "~0").replaceAll("/", "~1");
const objectOrAbsent = (value: unknown): boolean => value === undefined || isPlainObject(value);

const asDirections = (result: Exclude<DiffRuleResult, undefined>): readonly DiffDirection[] =>
  Array.isArray(result[0]) ? (result as readonly DiffDirection[]) : [result as DiffDirection];

function compareMembers(
  before: unknown,
  after: unknown,
  at: WalkAt,
  context: CompareContext,
  changes: MutableChanges,
): void {
  const beforeObj = isPlainObject(before) ? before : undefined;
  const afterObj = isPlainObject(after) ? after : undefined;
  const keys = new Set([...Object.keys(beforeObj ?? {}), ...Object.keys(afterObj ?? {})]);
  for (const key of keys) {
    const segment = escapeSegment(key);
    const path = at.path === "/environments" ? ENVIRONMENT : `${at.path}/${segment}`;
    compare(
      beforeObj?.[key],
      afterObj?.[key],
      { pointer: `${at.pointer}/${segment}`, path, segments: [...at.segments, key] },
      context,
      changes,
    );
  }
}

function compare(
  before: unknown,
  after: unknown,
  at: WalkAt,
  context: CompareContext,
  changes: MutableChanges,
): void {
  if (deepEqual(before, after)) {
    return;
  }
  const row = CONFIG_KEY_CLASSES[at.path];
  if (
    row === LEAVES
      ? objectOrAbsent(before) && objectOrAbsent(after)
      : row !== undefined && isPlainObject(before) && isPlainObject(after)
  ) {
    compareMembers(before, after, at, context, changes);
    return;
  }
  const direction: DiffRuleResult =
    typeof row === "function"
      ? row(before, after, { ...context, segments: at.segments })
      : [WIDENING, "unclassified"];
  if (direction === undefined) {
    return;
  }
  const kind = before === undefined ? "added" : after === undefined ? "removed" : "changed";
  for (const [side, rule] of asDirections(direction)) {
    changes[side].push(Object.freeze({ pointer: at.pointer, kind, rule }));
  }
}

export const byPointer = (a: ConfigChange, b: ConfigChange): number =>
  compareCodeUnits(a.pointer, b.pointer);

const holdAll = (kind: ConfigChange["kind"], rule: string): ConfigDiff =>
  Object.freeze({
    narrowing: Object.freeze([]),
    widening: Object.freeze([Object.freeze({ pointer: "", kind, rule })]),
  });

const FIRST_VALID_CONFIG = holdAll("added", "first-valid-config");
const CLASSIFIER_ERROR = holdAll("changed", "classifier-error");

export function classifyConfigDiff(
  previous: SqlServerConfig | undefined,
  next: SqlServerConfig,
): ConfigDiff {
  try {
    if (previous === undefined) {
      return FIRST_VALID_CONFIG;
    }
    const changes: MutableChanges = { [NARROWING]: [], [WIDENING]: [] };
    compareMembers(
      previous,
      next,
      { pointer: "", path: "", segments: [] },
      { previous, next },
      changes,
    );
    return Object.freeze({
      narrowing: Object.freeze(changes[NARROWING].sort(byPointer)),
      widening: Object.freeze(changes[WIDENING].sort(byPointer)),
    });
  } catch {
    return CLASSIFIER_ERROR;
  }
}
