import { ConfigError } from "../config/model.ts";
import type { SqlServerConfig } from "../config/types.ts";
import { planReload } from "../policy/config-diff.ts";
import { anyFenceRefusal, type FenceResolver, resolveFences } from "../policy/project-fence.ts";
import { ToolInputError } from "../policy/refusals.ts";
import { fileFingerprint } from "./config-fingerprint.ts";
import {
  assertNotWidening,
  buildApplyResult,
  buildConfigHeldNote,
  buildConfigInvalidNote,
  firstProblem,
} from "./config-generation-notes.ts";
import { parseAndCheckReload } from "./config-generation-reload.ts";
import type {
  ApplyConfigInput,
  ApplyConfigResult,
  ClosedEnvironmentEntry,
  ConfigHandle,
  ConfigLaunch,
  ConfigNotes,
  ConfigSource,
  GenerationRecord,
  GenerationSnapshot,
  InvalidState,
  PendingState,
  ServedEnvironmentRecord,
} from "./config-generation-types.ts";

const encoder = new TextEncoder();

function parseApplyCandidate(
  parse: (bytes: Uint8Array, sourceLabel: string) => SqlServerConfig,
  launch: ConfigLaunch,
  bytes: Uint8Array,
): SqlServerConfig {
  try {
    return parseAndCheckReload(parse, launch, bytes, "configText");
  } catch (error) {
    if (!(error instanceof ConfigError)) {
      throw error;
    }
    throw new ToolInputError(
      `configText is not a valid config, so nothing was written: ${firstProblem(error.message)}`,
    );
  }
}

function assertExpectedFingerprint(
  source: Pick<ConfigSource, "read">,
  expectedFingerprint: string,
): void {
  let current: string;
  try {
    current = fileFingerprint(source.read());
  } catch (error) {
    if (!(error instanceof ConfigError)) {
      throw error;
    }
    throw new ToolInputError(
      `the config file cannot be read, so nothing was written: ${firstProblem(error.message)}`,
      { code: "config-invalid" },
    );
  }
  if (current !== expectedFingerprint) {
    throw new ToolInputError(
      `the config file's fingerprint is not expectedFingerprint, so nothing was written`,
      { code: "config-fingerprint-mismatch" },
    );
  }
}

export interface ApplyHandleContext<TServed extends ServedEnvironmentRecord> {
  readonly source: ConfigSource;
  readonly parse: (bytes: Uint8Array, sourceLabel: string) => SqlServerConfig;
  readonly launch: ConfigLaunch;
  readonly resolveRoot?: FenceResolver | undefined;
  readonly getInForce: () => GenerationRecord<TServed> | undefined;
  readonly getPending: () => PendingState | undefined;
  readonly closed: ReadonlyMap<string, string>;
  readonly closedList: () => ClosedEnvironmentEntry[];
  readonly problemOf: (config: SqlServerConfig) => string | undefined;
  readonly markDirtyAndRefresh: () => void;
}

export function createConfigHandle<TServed extends ServedEnvironmentRecord>(
  ctx: ApplyHandleContext<TServed>,
): Readonly<ConfigHandle> {
  return Object.freeze({
    fingerprint: () => ctx.getInForce()?.fingerprint,
    apply({ configText, expectedFingerprint, inside }: ApplyConfigInput): ApplyConfigResult {
      const inForce = ctx.getInForce();
      const fenced =
        inForce === undefined ? undefined : anyFenceRefusal(inForce.state.fences, inside);
      if (fenced !== undefined) {
        throw fenced;
      }
      const bytes = encoder.encode(configText);
      const config = parseApplyCandidate(ctx.parse, ctx.launch, bytes);
      const candidate =
        inForce === undefined
          ? anyFenceRefusal(resolveFences(config, ctx.resolveRoot), inside)
          : undefined;
      if (candidate !== undefined) {
        throw candidate;
      }
      assertNotWidening(inForce?.config, config);
      assertExpectedFingerprint(ctx.source, expectedFingerprint);
      const plan = planReload(inForce?.config, config, ctx.problemOf);
      ctx.source.replace(bytes);
      ctx.markDirtyAndRefresh();
      return buildApplyResult({
        bytes,
        plan,
        generation: ctx.getInForce()?.number ?? 0,
        closed: ctx.closed,
        closedList: ctx.closedList,
        pending: ctx.getPending(),
      });
    },
  });
}

export function collectNotes<TServed extends ServedEnvironmentRecord>({
  path,
  inForce,
  pending,
  invalid,
  closed,
  closedSince,
  closedList,
}: {
  readonly path: string;
  readonly inForce: GenerationRecord<TServed> | undefined;
  readonly pending: PendingState | undefined;
  readonly invalid: InvalidState | undefined;
  readonly closed: ReadonlyMap<string, string>;
  readonly closedSince: string | undefined;
  readonly closedList: () => ClosedEnvironmentEntry[];
}): ConfigNotes {
  const extras: ConfigNotes = {};
  const generation = inForce?.number ?? 0;
  if (pending !== undefined) {
    extras.pendingWidening = [...pending.keys];
  }
  if (pending !== undefined || closed.size > 0) {
    extras.configHeld = buildConfigHeldNote({
      generation,
      inForce,
      pending,
      closed,
      closedSince,
      closedList,
    });
  }
  if (invalid !== undefined) {
    extras.configInvalid = buildConfigInvalidNote(path, invalid, generation);
  }
  return extras;
}

const NO_ENVIRONMENTS: ReadonlyMap<string, never> = Object.freeze(new Map<string, never>());

export function buildGenerationSnapshot<TServed extends ServedEnvironmentRecord>({
  path,
  inForce,
  startFailure,
  invalid,
  handle,
}: {
  readonly path: string;
  readonly inForce: GenerationRecord<TServed> | undefined;
  readonly startFailure: string | undefined;
  readonly invalid: InvalidState | undefined;
  readonly handle: Readonly<ConfigHandle>;
}): GenerationSnapshot<TServed> {
  if (inForce === undefined) {
    return Object.freeze({ failure: startFailure, environments: NO_ENVIRONMENTS, config: handle });
  }
  const { state } = inForce;
  return invalid === undefined
    ? Object.freeze({ ...state, config: handle })
    : Object.freeze({
        ...state,
        config: handle,
        invalid: `the config ${path} is not valid, so writes are refused until it is fixed: ${invalid.error}`,
      });
}
