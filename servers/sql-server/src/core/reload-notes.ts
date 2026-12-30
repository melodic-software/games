import type { SqlServerConfig } from "./config.ts";
import { byCodeUnit, type ConfigChange } from "./config-diff.ts";
import { compileAllowList, resolvedDefault } from "./patterns.ts";
import type { ClosedEnvironment, ReloadPlan } from "./reload-plan.ts";

export interface DatabaseChangeNote {
  readonly removed: boolean;
  readonly nextDefault?: string;
}

export interface PendingReloadState {
  readonly keys: readonly string[];
  readonly databases: ReadonlyMap<string, DatabaseChangeNote>;
  readonly held: readonly string[];
  readonly reason?: string;
  readonly since: number;
}

export interface ConfigHeldNote {
  readonly widening: readonly string[];
  readonly narrowingHeld?: readonly string[];
  readonly reason?: string;
  readonly closed?: readonly ClosedEnvironment[];
  readonly since: number;
  readonly next: string;
}

const pointersOf = (changes: readonly ConfigChange[]): string[] => [
  ...new Set(changes.map(({ pointer }) => pointer)),
];

export function buildDatabaseChanges(
  plan: ReloadPlan,
  wantedConfig: SqlServerConfig,
  environments: readonly string[],
  previousPending?: PendingReloadState,
): Map<string, DatabaseChangeNote> {
  const waiting = pointersOf(plan.widening);
  const removals = pointersOf(plan.applied.filter(({ rule }) => rule === "database-removed"));
  const changes = new Map<string, DatabaseChangeNote>();
  for (const name of environments) {
    const entry = plan.config?.environments[name];
    const wanted = wantedConfig.environments[name];
    const listPointer = `/environments/${name}/databases`;
    const listWaits = waiting.includes(listPointer);
    if (
      entry === undefined ||
      wanted === undefined ||
      !(listWaits || waiting.includes(`/environments/${name}/defaultDatabase`))
    ) {
      continue;
    }
    const next = resolvedDefault(wanted);
    const moves =
      next !== undefined &&
      next !== resolvedDefault(entry) &&
      compileAllowList(entry.databases)(next);
    changes.set(name, {
      removed:
        listWaits &&
        (removals.includes(listPointer) || Boolean(previousPending?.databases.get(name)?.removed)),
      ...(moves ? { nextDefault: next } : {}),
    });
  }
  return changes;
}

export function buildPendingState(
  plan: ReloadPlan,
  databases: ReadonlyMap<string, DatabaseChangeNote>,
  nowMs: number,
): PendingReloadState | undefined {
  if (plan.widening.length + plan.held.length === 0) {
    return undefined;
  }
  return {
    keys: pointersOf(plan.widening),
    databases,
    held: pointersOf(plan.held),
    ...(plan.reason === undefined ? {} : { reason: plan.reason }),
    since: nowMs,
  };
}

function databaseChangeMessage(environment: string, note: DatabaseChangeNote): string[] {
  const said: string[] = [
    ...(note.removed ? ["the removal from databases is in force"] : []),
    ...(note.nextDefault === undefined
      ? []
      : [
          `from the next server start (an /mcp reconnect) a call that names no database runs in ${note.nextDefault}`,
        ]),
  ];
  return said.length === 0 ? [] : [`in environment ${environment} ${said.join(" and ")}`];
}

export function buildConfigHeldNote(input: {
  readonly pending: PendingReloadState | undefined;
  readonly closed: ReadonlyMap<string, string>;
  readonly closedSince: number | undefined;
}): ConfigHeldNote | undefined {
  const { pending, closed, closedSince } = input;
  if (pending === undefined && closed.size === 0) {
    return undefined;
  }
  const next: string[] = [];
  if (pending !== undefined) {
    next.push(
      pending.held.length === 0
        ? "the keys in widening widen access, so they wait for the next server start (an /mcp reconnect); every other key of the change is in force"
        : "the keys in widening widen access, and the keys in narrowingHeld wait with them for the reason given, until the next server start (an /mcp reconnect); every other key of the change is in force",
      ...[...pending.databases]
        .filter(([environment]) => !closed.has(environment))
        .flatMap(([environment, change]) => databaseChangeMessage(environment, change)),
    );
  }
  if (closed.size > 0) {
    next.push(
      "each environment in closed refuses every call until the next server start (an /mcp reconnect), for the reason given; a later change does not reopen it",
    );
  }
  const closedList =
    closed.size === 0
      ? undefined
      : [...closed]
          .sort(([a], [b]) => byCodeUnit(a, b))
          .map(([environment, reason]) => ({ environment, reason }));
  return {
    widening: pending?.keys ?? [],
    ...(pending !== undefined && pending.held.length > 0 ? { narrowingHeld: pending.held } : {}),
    ...(pending?.reason === undefined ? {} : { reason: pending.reason }),
    ...(closedList === undefined ? {} : { closed: closedList }),
    since: pending?.since ?? closedSince ?? 0,
    next: next.join("; "),
  };
}
