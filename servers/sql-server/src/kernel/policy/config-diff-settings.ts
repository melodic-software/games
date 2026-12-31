import { ENCRYPT } from "../config/defaults.ts";
import { tierDefaultReaches } from "../config/merge.ts";
import type { SqlServerConfig } from "../config/types.ts";
import {
  type DiffContext,
  type DiffDirection,
  type DiffRule,
  deepEqual,
  merged,
  NARROWING,
  requireEnv,
  sharedEnvironments,
  valueAt,
  WIDENING,
} from "./config-diff-rules.ts";

const trusts = (config: SqlServerConfig, name: string): boolean =>
  Boolean(merged(config, name).connection.trustServerCertificate);

export const trustServerCertificate: DiffRule = (_before, _after, context) => {
  const shared = sharedEnvironments(context);
  if (shared.some((name) => !trusts(context.previous, name) && trusts(context.next, name))) {
    return [WIDENING, "tls-loosened"];
  }
  if (shared.some((name) => trusts(context.previous, name) && !trusts(context.next, name))) {
    return [NARROWING, "tls-tightened"];
  }
  return undefined;
};

const projectRoots = (config: SqlServerConfig, name: string): readonly string[] | undefined =>
  requireEnv(config, name).allowedProjectRoots ?? config.allowedProjectRoots;

const rootsWiden = (
  before: readonly string[] | undefined,
  after: readonly string[] | undefined,
): boolean =>
  before !== undefined && (after === undefined || after.some((root) => !before.includes(root)));

export const allowedProjectRoots: DiffRule = (_before, _after, context) => {
  const changes = sharedEnvironments(context).map(
    (name) => [projectRoots(context.previous, name), projectRoots(context.next, name)] as const,
  );
  if (changes.some(([before, after]) => rootsWiden(before, after))) {
    return [WIDENING, "project-roots-widened"];
  }
  if (changes.some(([before, after]) => rootsWiden(after, before))) {
    return [NARROWING, "project-roots-narrowed"];
  }
  return undefined;
};

const leavesLoosened =
  <T>(
    readValue: (config: SqlServerConfig, name: string) => T,
    loosened: (value: T) => boolean,
    [widened, narrowed]: readonly [string, string],
  ): DiffRule =>
  (_before, _after, context) => {
    const changes = sharedEnvironments(context)
      .map((name) => [readValue(context.previous, name), readValue(context.next, name)] as const)
      .filter(([before, after]) => before !== after);
    if (changes.some(([before]) => !loosened(before))) {
      return [WIDENING, widened];
    }
    return changes.length === 0 ? undefined : [NARROWING, narrowed];
  };

export const READ_VALIDATE: DiffRule = leavesLoosened(
  (config, name) => Boolean(merged(config, name).read.validate ?? true),
  (checked) => !checked,
  ["read-validate-changed", "read-validate-on"],
);

export const ENCRYPT_RULE: DiffRule = leavesLoosened(
  (config, name) => merged(config, name).connection.encrypt ?? ENCRYPT,
  (encrypt) => encrypt === "optional",
  ["encrypt-changed", "tls-tightened"],
);

export const local: DiffRule = (before, after) => {
  if (after) {
    return [WIDENING, "local-changed"];
  }
  return before ? [NARROWING, "local-removed"] : undefined;
};

export const writeMode: DiffRule = (_before, after) =>
  after === "off" ? [NARROWING, "write-mode-off"] : [WIDENING, "write-mode-loosened"];

export const scriptsMode: DiffRule = (_before, after) =>
  (after ?? "off") === "off" ? [NARROWING, "scripts-mode-off"] : [WIDENING, "scripts-mode-on"];

export const lowerNarrows =
  (fallback: number, name: string): ((before: unknown, after: unknown) => DiffDirection) =>
  (before, after) =>
    ((after as number | undefined) ?? fallback) < ((before as number | undefined) ?? fallback)
      ? [NARROWING, `${name}-lowered`]
      : [WIDENING, `${name}-raised`];

export function acceptedClients(before: unknown, after: unknown): DiffDirection {
  if (after === undefined) {
    return [WIDENING, "accepted-clients-removed"];
  }
  const nextList = after as readonly string[];
  const prevList = before as readonly string[] | undefined;
  if (prevList === undefined || nextList.every((name) => prevList.includes(name))) {
    return [NARROWING, "accepted-clients-narrowed"];
  }
  return [WIDENING, "accepted-clients-added"];
}

export function keepText(before: unknown, after: unknown): DiffDirection | undefined {
  if (Boolean(before) === Boolean(after)) {
    return undefined;
  }
  return after ? [WIDENING, "audit-text-changed"] : [NARROWING, "audit-text-dropped"];
}

export const inherited =
  (
    direction: (before: unknown, after: unknown, context: DiffContext) => DiffDirection | undefined,
  ): DiffRule =>
  (_before, _after, context) => {
    const { previous, next, segments } = context;
    const fromDefaults = segments[0] === "defaults";
    const path = fromDefaults ? segments.slice(1) : segments.slice(2);
    const envName = segments[1];
    const reached = fromDefaults
      ? sharedEnvironments(context).filter(
          (name) =>
            [previous, next].every((config) =>
              tierDefaultReaches(requireEnv(config, name), path),
            ) &&
            [previous, next].some(
              (config) => valueAt(requireEnv(config, name), path) === undefined,
            ),
        )
      : envName === undefined
        ? []
        : [envName];
    const directions = reached
      .map(
        (name) =>
          [valueAt(merged(previous, name), path), valueAt(merged(next, name), path)] as const,
      )
      .filter(([before, after]) => !deepEqual(before, after))
      .map(([before, after]) => direction(before, after, context))
      .filter((found): found is DiffDirection => found !== undefined);
    return directions.find(([side]) => side === WIDENING) ?? directions[0];
  };
