import { ConfigError } from "../config/model.ts";
import { bindReload } from "../config/registration.ts";
import type { SqlServerConfig } from "../config/types.ts";
import { planReload, type ReloadPlan } from "../policy/config-diff.ts";
import { resolveFences } from "../policy/project-fence.ts";
import { configFingerprint, fileFingerprint } from "./config-fingerprint.ts";
import {
  buildGenerationSnapshot,
  collectNotes,
  createConfigHandle,
} from "./config-generation-apply.ts";
import {
  buildAnnouncement,
  buildPendingState,
  buildReloadNamedFields,
  firstProblem,
  sameMarkers,
} from "./config-generation-notes.ts";
import {
  loadInitialGeneration,
  parseAndCheckReload,
  recordTextDropped,
  retireChanged,
  validateReloadCandidate,
} from "./config-generation-reload.ts";
import type {
  ClosedEnvironmentEntry,
  ConfigGenerations,
  ConfigGenerationsOptions,
  ConfigMarkers,
  GenerationRecord,
  GenerationSnapshot,
  InvalidState,
  PendingState,
  ServedEnvironmentRecord,
} from "./config-generation-types.ts";
import { formatEvent } from "./session.ts";

const SAME_TICK_MS = 2_000;

interface SeenState {
  readonly markers: ConfigMarkers | undefined;
  readonly readAt: number;
}

export function createConfigGenerations<TServed extends ServedEnvironmentRecord>({
  source,
  parse,
  launch,
  serve,
  retire,
  clock,
  resolveRoot,
  log = () => {},
  publish = () => {},
}: ConfigGenerationsOptions<TServed>): Readonly<ConfigGenerations<TServed>> {
  let inForce: GenerationRecord<TServed> | undefined;
  let startFailure: string | undefined;
  let invalid: InvalidState | undefined;
  let pending: PendingState | undefined;
  const closed = new Map<string, string>();
  let closedSince: string | undefined;
  let seen: SeenState | undefined;
  let judged: string | undefined;
  let dirty = false;

  const closedList = (): ClosedEnvironmentEntry[] =>
    [...closed].map(([environment, reason]) => ({ environment, reason }));

  const report = (outcome: string, fields: Readonly<Record<string, unknown>>): void =>
    log(
      formatEvent({
        event: "config-reload",
        path: source.path,
        generation: inForce?.number ?? 0,
        outcome,
        ...fields,
        ...(closed.size === 0 ? {} : { closed: JSON.stringify([...closed.keys()]) }),
      }),
    );

  const announce = (): void => {
    try {
      publish(buildAnnouncement(inForce, pending, closed, closedSince));
    } catch (error) {
      log(formatEvent({ event: "reload-state-not-written", error }));
    }
  };

  const statOrUndefined = (): ConfigMarkers | undefined => {
    try {
      return source.stat();
    } catch {
      return undefined;
    }
  };

  const problemOf = (config: SqlServerConfig): string | undefined =>
    validateReloadCandidate(parse, launch, source.path, config);

  function start(): void {
    const markers = statOrUndefined();
    const initial = loadInitialGeneration({ source, parse, launch, serve, resolveRoot });
    inForce = initial.inForce;
    startFailure = initial.startFailure;
    invalid = initial.invalid;
    judged = initial.judged;
    seen = { markers, readAt: clock.now() };
  }

  function commitGeneration(plan: ReloadPlan, fingerprint: string, held: boolean): void {
    if (inForce === undefined || plan.config === undefined) {
      return;
    }
    for (const { environment, reason } of plan.closed) {
      if (launch.environments.includes(environment) && !closed.has(environment)) {
        closed.set(environment, reason);
      }
    }
    if (closed.size > 0) {
      closedSince ??= new Date(clock.now()).toISOString();
    }
    const previous = inForce.state.environments;
    const bound = bindReload(plan.config, launch.environments, {
      write: launch.write,
      previous: new Map([...previous].map(([name, served]) => [name, served.binding])),
      closed,
    });
    inForce = {
      number: inForce.number + 1,
      config: plan.config,
      fingerprint: held ? configFingerprint(plan.config) : fingerprint,
      state: Object.freeze({
        write: launch.write,
        environments: serve(bound, { config: plan.config }),
        closed: new Map(closed),
        fences: resolveFences(plan.config, resolveRoot),
      }),
    };
    retireChanged(previous, bound, retire);
    recordTextDropped(previous, inForce.state.environments, inForce.fingerprint, log);
  }

  function parseForJudge(bytes: Uint8Array, fingerprint: string): SqlServerConfig | undefined {
    try {
      return parseAndCheckReload(parse, launch, bytes, `--config ${source.path}`);
    } catch (error) {
      const isConfig = error instanceof ConfigError;
      invalid = {
        error: isConfig ? firstProblem(error.message) : "the config could not be checked",
        fingerprint,
      };
      report("invalid", { reason: invalid.error, ...(isConfig ? {} : { error }) });
      return undefined;
    }
  }

  function judge(bytes: Uint8Array, fingerprint: string): void {
    const config = parseForJudge(bytes, fingerprint);
    if (config === undefined) {
      return;
    }
    invalid = undefined;
    const plan = planReload(inForce?.config, config, problemOf);
    pending = buildPendingState(plan, fingerprint, clock.now());
    const held = pending !== undefined;
    const named = buildReloadNamedFields(plan, pending);
    if (plan.applied.length === 0) {
      if (!held && inForce !== undefined) {
        inForce = { ...inForce, fingerprint };
      }
      report(held ? "held" : "unchanged", named);
      announce();
      return;
    }
    commitGeneration(plan, fingerprint, held);
    report(held ? "partial" : "applied", named);
    announce();
  }

  function refresh(): void {
    const markers = statOrUndefined();
    const sameTick =
      markers !== undefined &&
      seen?.readAt !== undefined &&
      Math.abs(seen.readAt - markers.mtimeMs) < SAME_TICK_MS;
    if (!dirty && !sameTick && sameMarkers(markers, seen?.markers)) {
      return;
    }
    dirty = false;
    let bytes: Uint8Array;
    try {
      bytes = source.read();
    } catch (error) {
      seen = undefined;
      const reason =
        error instanceof ConfigError ? error.message : `cannot read --config ${source.path}`;
      if (invalid?.error !== reason || invalid.fingerprint !== undefined) {
        invalid = { error: reason };
        judged = undefined;
        report("invalid", { reason });
      }
      return;
    }
    seen = { markers, readAt: clock.now() };
    const fingerprint = fileFingerprint(bytes);
    if (fingerprint === judged) {
      return;
    }
    judged = fingerprint;
    judge(bytes, fingerprint);
  }

  const handle = createConfigHandle({
    source,
    parse,
    launch,
    resolveRoot,
    getInForce: () => inForce,
    getPending: () => pending,
    closed,
    closedList,
    problemOf,
    markDirtyAndRefresh: () => {
      dirty = true;
      refresh();
    },
  });

  const peek = (): GenerationSnapshot<TServed> =>
    buildGenerationSnapshot({ path: source.path, inForce, startFailure, invalid, handle });

  start();
  const stopWatching = source.watch(() => {
    dirty = true;
  });

  return Object.freeze({
    current() {
      refresh();
      return peek();
    },
    peek,
    notes: () =>
      collectNotes({
        path: source.path,
        inForce,
        pending,
        invalid,
        closed,
        closedSince,
        closedList,
      }),
    generation: () => inForce?.number ?? 0,
    close: () => stopWatching(),
  });
}
