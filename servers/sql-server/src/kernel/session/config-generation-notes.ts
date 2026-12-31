import { effectiveSettings } from "../config/defaults.ts";
import type { EnvironmentBinding, SqlServerConfig } from "../config/types.ts";
import type { ReloadPlan } from "../policy/config-diff.ts";
import { classifyConfigDiff } from "../policy/config-diff.ts";
import type { ConfigChange } from "../policy/config-diff-rules.ts";
import { ToolInputError } from "../policy/refusals.ts";
import { fileFingerprint } from "./config-fingerprint.ts";
import type {
  ApplyConfigResult,
  ClosedEnvironmentEntry,
  ConfigHeldNote,
  ConfigInvalidNote,
  ConfigMarkers,
  GenerationRecord,
  InvalidState,
  PendingState,
  ReloadAnnouncement,
  RetireNotification,
  ServedEnvironmentRecord,
} from "./config-generation-types.ts";
import { authOf, compareConnectionIdentity } from "./pool-registry.ts";
import type { SessionRole } from "./pool-types.ts";

export const firstProblem = (message: string): string => {
  const [head = message, next] = message.split("\n");
  return next === undefined ? head : `${head} ${next}`;
};

export const sameMarkers = (a: ConfigMarkers | undefined, b: ConfigMarkers | undefined): boolean =>
  a !== undefined &&
  b !== undefined &&
  a.mtimeMs === b.mtimeMs &&
  a.ctimeMs === b.ctimeMs &&
  a.size === b.size;

const pointers = (changes: readonly ConfigChange[]): string[] =>
  changes.map(({ pointer }) => pointer);

export function buildAnnouncement<TServed extends ServedEnvironmentRecord>(
  inForce: GenerationRecord<TServed> | undefined,
  pending: PendingState | undefined,
  closed: ReadonlyMap<string, string>,
  closedSince: string | undefined,
): ReloadAnnouncement | undefined {
  if (pending === undefined && closed.size === 0) {
    return undefined;
  }
  const payload: ReloadAnnouncement = {
    fingerprint: inForce?.fingerprint,
    pending: pending === undefined ? [] : [...pending.keys],
  };
  if (pending !== undefined && pending.held.length > 0) {
    payload.narrowingHeld = [...pending.held];
  }
  if (closed.size > 0) {
    payload.closed = [...closed.keys()];
  }
  payload.since = pending?.since ?? closedSince;
  return payload;
}

export function retireRoleIfChanged(
  name: string,
  old: ServedEnvironmentRecord,
  next: EnvironmentBinding | undefined,
  role: SessionRole,
  retire: (notice: RetireNotification) => void,
): void {
  const auth = authOf(old.binding, role);
  if (auth === undefined) {
    return;
  }
  if (next === undefined || authOf(next, role) === undefined) {
    retire({ environment: name, role, auth, removed: true });
    return;
  }
  const identity = compareConnectionIdentity(
    old.binding,
    next,
    role,
    effectiveSettings(old.binding),
    effectiveSettings(next),
  );
  if (!identity.same) {
    retire({ environment: name, role, auth, removed: false });
  }
}

export function buildPendingState(
  plan: ReloadPlan,
  fingerprint: string,
  nowMs: number,
): PendingState | undefined {
  if (plan.widening.length + plan.held.length === 0) {
    return undefined;
  }
  return {
    keys: pointers(plan.widening),
    held: pointers(plan.held),
    ...(plan.reason === undefined ? {} : { reason: plan.reason }),
    fingerprint,
    since: new Date(nowMs).toISOString(),
  };
}

export function buildReloadNamedFields(
  plan: ReloadPlan,
  pending: PendingState | undefined,
): Record<string, unknown> {
  const named: Record<string, unknown> = {};
  if (plan.applied.length > 0) {
    named.narrowing = JSON.stringify(pointers(plan.applied));
  }
  if (pending !== undefined) {
    named.widening = JSON.stringify(pending.keys);
  }
  if (plan.held.length > 0 && pending !== undefined) {
    named.narrowingHeld = JSON.stringify(pending.held);
    named.reason = plan.reason;
  }
  return named;
}

function heldNextMessage(pending: PendingState | undefined, hasClosed: boolean): string {
  const next: string[] = [];
  if (pending !== undefined) {
    next.push(
      pending.held.length === 0
        ? "the keys in widening widen access, so they wait for the next server start (an /mcp reconnect); every other key of the change is in force"
        : "the keys in widening widen access, and the keys in narrowingHeld wait with them for the reason given, until the next server start (an /mcp reconnect); every other key of the change is in force",
      "removals may already apply, and the default database can change at the next server start; describe_environments shows the present one",
    );
  }
  if (hasClosed) {
    next.push(
      "each environment in closed refuses every call until the next server start (an /mcp reconnect), for the reason given; a later change does not reopen it",
    );
  }
  return next.join("; ");
}

export function buildConfigHeldNote<TServed extends ServedEnvironmentRecord>({
  generation,
  inForce,
  pending,
  closed,
  closedSince,
  closedList,
}: {
  readonly generation: number;
  readonly inForce: GenerationRecord<TServed> | undefined;
  readonly pending: PendingState | undefined;
  readonly closed: ReadonlyMap<string, string>;
  readonly closedSince: string | undefined;
  readonly closedList: () => ClosedEnvironmentEntry[];
}): ConfigHeldNote {
  const held: ConfigHeldNote = {
    generation,
    widening: pending === undefined ? [] : [...pending.keys],
  };
  if (pending !== undefined && pending.held.length > 0) {
    held.narrowingHeld = [...pending.held];
    held.reason = pending.reason;
  }
  if (closed.size > 0) {
    held.closed = closedList();
  }
  held.fingerprint = pending?.fingerprint ?? inForce?.fingerprint;
  held.since = pending?.since ?? closedSince;
  held.next = heldNextMessage(pending, closed.size > 0);
  return held;
}

export function buildConfigInvalidNote(
  path: string,
  invalid: InvalidState,
  generation: number,
): ConfigInvalidNote {
  return {
    path,
    error: invalid.error,
    generation,
    ...(invalid.fingerprint === undefined ? {} : { fingerprint: invalid.fingerprint }),
  };
}

export function assertNotWidening(
  currentConfig: SqlServerConfig | undefined,
  nextConfig: SqlServerConfig,
): void {
  const { widening } = classifyConfigDiff(currentConfig, nextConfig);
  if (widening.length === 0) {
    return;
  }
  const named = widening
    .map(({ pointer, rule }) => `${pointer === "" ? "(whole config)" : pointer} (${rule})`)
    .join(", ");
  throw new ToolInputError(
    `configText widens ${named}, so nothing was written; a person makes a widening change in the config file by hand and restarts the server`,
    { code: "config-widening" },
  );
}

export function buildApplyResult({
  bytes,
  plan,
  generation,
  closed,
  closedList,
  pending,
}: {
  readonly bytes: Uint8Array;
  readonly plan: ReloadPlan;
  readonly generation: number;
  readonly closed: ReadonlyMap<string, string>;
  readonly closedList: () => ClosedEnvironmentEntry[];
  readonly pending: PendingState | undefined;
}): ApplyConfigResult {
  return {
    written: true,
    fingerprint: fileFingerprint(bytes),
    generation,
    narrowing: plan.applied,
    widening: plan.widening,
    ...(plan.held.length === 0
      ? {}
      : {
          narrowingHeld: plan.held,
          ...(plan.reason === undefined ? {} : { reason: plan.reason }),
        }),
    ...(closed.size === 0 ? {} : { closed: closedList() }),
    pendingWidening: pending === undefined ? [] : [...pending.keys],
  };
}
