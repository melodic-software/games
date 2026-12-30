import {
  DEFAULT_WRITE_MAX_ROWS,
  DEFAULT_WRITE_MODE,
  ENCRYPT,
  type SqlServerConfig,
} from "./config.ts";
import { isPlainRecord } from "./outcomes.ts";
import { resolveEffectiveSettings } from "./preview-tokens.ts";

export type DiffDirection = "narrowing" | "widening";
export type DiffKind = "added" | "removed" | "changed";
export type DirectionEntry = readonly [DiffDirection, string];
export type DirectionResult = DirectionEntry | readonly DirectionEntry[] | undefined;

export interface DiffContext {
  readonly previous: SqlServerConfig;
  readonly next: SqlServerConfig;
  readonly segments: readonly string[];
}

type NumericLimitKey =
  "requestTimeoutMs" | "wallClockMs" | "lockTimeoutMs" | "rowCap" | "maxStatementChars";

const NARROWING: DiffDirection = "narrowing";
const WIDENING: DiffDirection = "widening";

const LIMIT_KEYS = new Set<string>([
  "requestTimeoutMs",
  "wallClockMs",
  "lockTimeoutMs",
  "rowCap",
  "maxStatementChars",
]);
const WRITE_LIMIT_KEYS = new Set<string>(["requestTimeoutMs", "lockTimeoutMs", "wallClockMs"]);

const ceiling = (value: number | undefined): number => value ?? Number.POSITIVE_INFINITY;

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  }
  if (isPlainRecord(a) && isPlainRecord(b)) {
    const keysA = Object.keys(a);
    return (
      keysA.length === Object.keys(b).length &&
      keysA.every((key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key]))
    );
  }
  return false;
}

const sharedEnvs = (previous: SqlServerConfig, next: SqlServerConfig): string[] =>
  Object.keys(next.environments).filter((name) => Object.hasOwn(previous.environments, name));

function effectiveLimit(
  config: SqlServerConfig,
  name: string,
  key: NumericLimitKey,
  write: boolean,
): number | undefined {
  const entry = config.environments[name];
  if (entry === undefined || (write && entry.write === undefined)) {
    return undefined;
  }
  const merged = {
    limits: { ...config.defaults?.limits, ...entry.limits },
    connection: { ...config.defaults?.connection, ...entry.connection },
  };
  const override = write
    ? { ...config.defaults?.write?.limits, ...entry.write?.limits }
    : undefined;
  return resolveEffectiveSettings(merged, override).limits[key];
}

function classifyLimit(key: NumericLimitKey, ctx: DiffContext, writeOnly: boolean): DirectionEntry {
  const shared = sharedEnvs(ctx.previous, ctx.next);
  const reached =
    ctx.segments[0] === "environments" ? shared.filter((n) => n === ctx.segments[1]) : shared;
  const risesFor = (name: string, write: boolean): boolean => {
    const before = effectiveLimit(ctx.previous, name, key, write);
    const after = effectiveLimit(ctx.next, name, key, write);
    return (
      (!write || (before !== undefined && after !== undefined)) && ceiling(after) > ceiling(before)
    );
  };
  if (writeOnly) {
    return reached.some((n) => risesFor(n, true))
      ? [WIDENING, "write-limit-raised"]
      : [NARROWING, "write-limit-lowered"];
  }
  const rises = reached.some(
    (n) => risesFor(n, false) || (WRITE_LIMIT_KEYS.has(key) && risesFor(n, true)),
  );
  return rises ? [WIDENING, "limit-raised"] : [NARROWING, "limit-lowered"];
}

export function classifyRoots(ctx: DiffContext): DirectionEntry | undefined {
  const widens = (b: readonly string[] | undefined, a: readonly string[] | undefined) =>
    b !== undefined && (a === undefined || a.some((root) => !b.includes(root)));
  const pairs = sharedEnvs(ctx.previous, ctx.next).map(
    (n) =>
      [
        ctx.previous.environments[n]?.allowedProjectRoots ?? ctx.previous.allowedProjectRoots,
        ctx.next.environments[n]?.allowedProjectRoots ?? ctx.next.allowedProjectRoots,
      ] as const,
  );
  if (pairs.some(([b, a]) => widens(b, a))) {
    return [WIDENING, "project-roots-widened"];
  }
  return pairs.some(([b, a]) => widens(a, b)) ? [NARROWING, "project-roots-narrowed"] : undefined;
}

function classifyBooleanTighten(
  readVal: (c: SqlServerConfig, n: string) => boolean,
  rules: readonly [string, string],
  ctx: DiffContext,
): DirectionEntry | undefined {
  const changes = sharedEnvs(ctx.previous, ctx.next)
    .map((n) => [readVal(ctx.previous, n), readVal(ctx.next, n)] as const)
    .filter(([b, a]) => b !== a);
  if (changes.some(([b]) => !b)) {
    return [WIDENING, rules[0]];
  }
  return changes.length === 0 ? undefined : [NARROWING, rules[1]];
}

function classifyWriteField(field: string, ctx: DiffContext): DirectionEntry | undefined {
  const envs =
    ctx.segments[0] === "environments"
      ? [ctx.segments[1] ?? ""]
      : sharedEnvs(ctx.previous, ctx.next).filter(
          (n) =>
            ctx.previous.environments[n]?.write !== undefined &&
            ctx.next.environments[n]?.write !== undefined,
        );
  if (field === "mode") {
    const modeOf = (c: SqlServerConfig, n: string) =>
      c.environments[n]?.write?.mode ?? c.defaults?.write?.mode ?? DEFAULT_WRITE_MODE;
    return envs.some(
      (n) => modeOf(ctx.previous, n) !== modeOf(ctx.next, n) && modeOf(ctx.next, n) !== "off",
    )
      ? [WIDENING, "write-mode-loosened"]
      : [NARROWING, "write-mode-off"];
  }
  if (field === "maxRows" || field === "confirmAbove") {
    const fallback = field === "maxRows" ? DEFAULT_WRITE_MAX_ROWS : Number.POSITIVE_INFINITY;
    const ruleBase = field === "maxRows" ? "max-rows" : "confirm-above";
    const valOf = (c: SqlServerConfig, n: string) =>
      c.environments[n]?.write?.[field] ?? c.defaults?.write?.[field] ?? fallback;
    const changed = envs.filter((n) => valOf(ctx.previous, n) !== valOf(ctx.next, n));
    if (changed.length === 0) {
      return undefined;
    }
    return changed.some((n) => valOf(ctx.next, n) > valOf(ctx.previous, n))
      ? [WIDENING, `${ruleBase}-raised`]
      : [NARROWING, `${ruleBase}-lowered`];
  }
  return [WIDENING, "widening-default"];
}

function classifyAcceptedClients(ctx: DiffContext): DirectionEntry | undefined {
  const envs =
    ctx.segments[0] === "environments"
      ? [ctx.segments[1] ?? ""]
      : sharedEnvs(ctx.previous, ctx.next);
  const valOf = (c: SqlServerConfig, n: string) =>
    c.environments[n]?.acceptedClients ??
    (c.environments[n]?.write === undefined ? undefined : c.defaults?.acceptedClients);
  const results = envs
    .map((n) => [valOf(ctx.previous, n), valOf(ctx.next, n)] as const)
    .filter(([b, a]) => !deepEqual(b, a))
    .map(
      ([b, a]): DirectionEntry =>
        a === undefined
          ? [WIDENING, "accepted-clients-removed"]
          : b === undefined || a.every((name) => b.includes(name))
            ? [NARROWING, "accepted-clients-narrowed"]
            : [WIDENING, "accepted-clients-added"],
    );
  return results.find(([side]) => side === WIDENING) ?? results[0];
}

export function classifyNestedLeaf(
  path: string,
  before: unknown,
  after: unknown,
  ctx: DiffContext,
): DirectionResult {
  const leaf = ctx.segments.at(-1) ?? "";
  if (path.endsWith(`/limits/${leaf}`) && LIMIT_KEYS.has(leaf)) {
    return classifyLimit(leaf as NumericLimitKey, ctx, path.includes("/write/limits/"));
  }
  if (path.endsWith("/connection/trustServerCertificate")) {
    return classifyBooleanTighten(
      (c, n) =>
        Boolean(
          c.environments[n]?.connection?.trustServerCertificate ??
            c.defaults?.connection?.trustServerCertificate,
        ),
      ["tls-loosened", "tls-tightened"],
      ctx,
    );
  }
  if (path.endsWith("/connection/encrypt")) {
    return classifyBooleanTighten(
      (c, n) =>
        (c.environments[n]?.connection?.encrypt ?? c.defaults?.connection?.encrypt ?? ENCRYPT) ===
        "optional",
      ["encrypt-changed", "tls-tightened"],
      ctx,
    );
  }
  if (path.endsWith("/read/validate")) {
    return classifyBooleanTighten(
      (c, n) => !(c.environments[n]?.read?.validate ?? c.defaults?.read?.validate ?? true),
      ["read-validate-changed", "read-validate-on"],
      ctx,
    );
  }
  if (path.endsWith("/acceptedClients")) {
    return classifyAcceptedClients(ctx);
  }
  if (path.endsWith("/audit/keepText")) {
    return Boolean(before) === Boolean(after)
      ? undefined
      : after
        ? [WIDENING, "audit-text-changed"]
        : [NARROWING, "audit-text-dropped"];
  }
  return path.includes("/write/") ? classifyWriteField(leaf, ctx) : [WIDENING, "widening-default"];
}
