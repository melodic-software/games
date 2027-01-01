import {
  type ClockPort,
  DiagnosticError,
  type ExecPort,
  formatDiagnosticError,
  isRunCompleted,
} from "@melodic-software/github-cli";

import {
  type AllowedVerifyMode,
  type BoundedRunSettings,
  MAX_COUNTED_RUNS,
  type ReadonlyRunSettings,
  type ResolvedCloudAgentConfig,
  type WarningPort,
} from "./config.ts";
import { type BoundedRunKind, matchesBoundedRunMode } from "./dispatch-context.ts";
import { CloudAgentError } from "./errors.ts";
import {
  type ActiveRunRef,
  findDraftPrRunRefusals,
  findOrgActiveRunRefusals,
  findOtherRunRefusals,
  findReadonlyRunRefusals,
  findReserveRefusals,
  NOT_ENABLED_REFUSAL,
  type Reading,
  type Refusal,
} from "./placement-policy.ts";
import type { ApiBudget, GitHubPort, ListedRun } from "./port-types.ts";
import { type RepositoryFacts, readRepositoryFacts } from "./repository-facts.ts";
import { createStartedRuns, type RunLocation } from "./started-runs.ts";

type GatedAction = BoundedRunKind | "otherRun" | "issue" | "cancelRun" | "deleteRun";

const ACTION_PHRASE: Readonly<Record<GatedAction, string>> = Object.freeze({
  readonlyRun: "start a read-only run",
  draftPrRun: "start a draft pull request run",
  otherRun: "start a workflow run",
  issue: "create an issue",
  cancelRun: "cancel a run",
  deleteRun: "delete a run",
});

interface RunTarget {
  readonly repository: string;
  readonly usesContextRepositories: boolean;
}

interface PlacementVerdict {
  readonly allowed: boolean;
  readonly reasons: readonly Refusal[];
}

interface ActiveRunLimit {
  readonly active: number | null;
  readonly limit: number;
  readonly startsLeft: number | null;
}

type ActiveRunLimits = Readonly<
  Partial<Record<BoundedRunKind | "allRepositories", ActiveRunLimit>>
>;

export interface CloudTargetDescription extends Readonly<Record<BoundedRunKind, PlacementVerdict>> {
  readonly repository: string;
  readonly contextRepositoriesAllowed: boolean | null;
  readonly activeRunLimits: ActiveRunLimits;
  readonly rateLimits: { readonly rest: ApiBudget } | null;
}

interface AuthorizedBoundedRun {
  readonly settings: BoundedRunSettings & { readonly verifyMode?: AllowedVerifyMode | undefined };
  readonly activeRuns: number | undefined;
}

export interface PlacementGate {
  describe(repository: string): Promise<CloudTargetDescription>;
  authorizeBoundedRun(kind: BoundedRunKind, target: RunTarget): Promise<AuthorizedBoundedRun>;
  /** Counts a started run against the run limit until GitHub lists it as completed. */
  recordBoundedRun(kind: BoundedRunKind, location: RunLocation, runId: number | undefined): void;
  authorizeOtherRun(target: RunTarget): Promise<void>;
  authorizeIssue(repository: string): Promise<void>;
  authorizeCancel(repository: string): void;
  authorizeDelete(repository: string): void;
}

const READ_FAILURE = "The read failed.";
const MAX_ORG_RUN_READ_CONCURRENCY = 6;

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<readonly R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, limit), items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        const index = nextIndex;
        nextIndex += 1;
        results[index] = await worker(items[index] as T);
      }
    }),
  );
  return results;
}

function describeWithCause(error: unknown): string {
  const { error: message } = formatDiagnosticError(error);
  const cause = error instanceof Error ? error.cause : undefined;
  return cause === undefined ? message : `${message} Cause: ${String(cause)}`;
}

function createDenial(
  action: GatedAction,
  repository: string,
  reasons: readonly Refusal[],
): CloudAgentError {
  return new CloudAgentError(
    "POLICY_DENIED",
    `Cannot ${ACTION_PHRASE[action]} on ${repository}.`,
    undefined,
    { reasons },
  );
}

function assertNoRefusals(
  action: GatedAction,
  repository: string,
  reasons: readonly Refusal[],
): void {
  if (reasons.length > 0) {
    throw createDenial(action, repository, reasons);
  }
}

function toActiveRunLimit(activeRuns: Reading<number | undefined>, limit: number): ActiveRunLimit {
  const active = activeRuns.known ? activeRuns.value : undefined;
  if (active === undefined) {
    return { active: null, limit, startsLeft: null };
  }
  return { active, limit, startsLeft: Math.max(0, limit - active) };
}

function uniqueBoundedWorkflows(config: ResolvedCloudAgentConfig): readonly string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const run of [config.readonlyRun, config.draftPrRun]) {
    if (run === undefined) {
      continue;
    }
    const key = run.workflow.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(run.workflow);
  }
  return out;
}

function dedupeRunIds(ids: readonly number[]): readonly number[] {
  return [...new Set(ids)];
}

function dedupeRunRefs(refs: readonly ActiveRunRef[]): readonly ActiveRunRef[] {
  const seen = new Set<string>();
  const out: ActiveRunRef[] = [];
  for (const ref of refs) {
    const key = `${ref.repository.toLowerCase()}#${ref.runId}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(ref);
  }
  return out;
}

interface OrgActiveStatus {
  readonly orgActiveRuns: Reading<number>;
  readonly orgActiveRunIds: readonly number[];
  readonly orgActiveRunRefs: readonly ActiveRunRef[];
}

function collectLocationActiveRefs(
  repository: string,
  activeListed: readonly ListedRun[],
  unlistedIds: readonly number[],
): readonly ActiveRunRef[] {
  const listedRefs = activeListed.flatMap((run) =>
    run.id === undefined ? [] : [{ repository, runId: run.id }],
  );
  const unlistedRefs = unlistedIds.map((runId) => ({ repository, runId }));
  return [...listedRefs, ...unlistedRefs];
}

function summarizeOrgActiveRuns(
  results: readonly {
    readonly location: RunLocation;
    readonly reading: Reading<readonly ListedRun[] | undefined>;
  }[],
  startedRuns: ReturnType<typeof createStartedRuns>,
  maxActiveTotal: number,
): OrgActiveStatus {
  let total = 0;
  let truncated = false;
  const refs: ActiveRunRef[] = [];
  for (const { location, reading } of results) {
    if (!reading.known) {
      return { orgActiveRuns: reading, orgActiveRunIds: [], orgActiveRunRefs: [] };
    }
    const listed = reading.value ?? [];
    const activeListed = listed.filter((run) => !isRunCompleted(run));
    if (activeListed.length >= MAX_COUNTED_RUNS) {
      truncated = true;
    }
    const started = startedRuns.countUnfinished(location, listed);
    total += activeListed.length + started.unlisted;
    refs.push(...collectLocationActiveRefs(location.repository, activeListed, started.unlistedIds));
  }
  if (truncated && total < maxActiveTotal) {
    return {
      orgActiveRuns: {
        known: false,
        detail: `A repository returned ${MAX_COUNTED_RUNS} active runs, so the total active run count may be incomplete.`,
      },
      orgActiveRunIds: [],
      orgActiveRunRefs: [],
    };
  }
  const orgActiveRunRefs = dedupeRunRefs(refs);
  return {
    orgActiveRuns: { known: true, value: total },
    orgActiveRunIds: dedupeRunIds(orgActiveRunRefs.map((ref) => ref.runId)),
    orgActiveRunRefs,
  };
}

export function createPlacementGate(options: {
  readonly config: ResolvedCloudAgentConfig;
  readonly allowDispatch: boolean;
  readonly allowDelete: boolean;
  readonly github: Pick<GitHubPort, "getRepositoryMetadata" | "getApiBudget" | "listRecentRuns">;
  readonly exec: ExecPort;
  readonly log?: WarningPort | undefined;
  readonly clock?: Pick<ClockPort, "now"> | undefined;
}): PlacementGate {
  const { config, github, exec, allowDispatch, allowDelete, log } = options;
  const startedRuns = createStartedRuns(options.clock ?? { now: Date.now });

  async function toReading<T>(
    read: () => Promise<T>,
    describeFailure: (error: unknown) => string = () => READ_FAILURE,
  ): Promise<Reading<T>> {
    try {
      return { known: true, value: await read() };
    } catch (error) {
      const detail = describeFailure(error);
      const rawCause = describeWithCause(error);
      if (rawCause !== detail) {
        log?.(`A cloud-agent read failed: ${rawCause}`);
      }
      return { known: false, detail };
    }
  }

  function readApiBudget(): Promise<Reading<ApiBudget>> {
    return toReading(() => github.getApiBudget());
  }

  async function readReserveBudget(
    read: typeof readApiBudget = readApiBudget,
  ): Promise<Reading<ApiBudget> | undefined> {
    return config.apiReserve === 0 ? undefined : read();
  }

  function readFacts(repository: string): Promise<Reading<RepositoryFacts>> {
    return toReading(
      () =>
        readRepositoryFacts({
          repository,
          command: config.factsCommand,
          timeoutMs: config.defaultTimeoutMs,
          exec,
        }),
      (error) => (error instanceof DiagnosticError ? error.message : READ_FAILURE),
    );
  }

  async function readVisibility(
    repository: string,
    facts: Reading<RepositoryFacts>,
  ): Promise<string | undefined> {
    if (facts.known) {
      return facts.value.visibility;
    }
    const metadata = await toReading(() => github.getRepositoryMetadata({ repository }));
    return metadata.known ? metadata.value.visibility : undefined;
  }

  function startReading(repository: string) {
    const recentRuns = new Map<string, Promise<Reading<readonly ListedRun[] | undefined>>>();
    let apiBudget: ReturnType<typeof readApiBudget> | undefined;
    let orgActivePromise: Promise<OrgActiveStatus> | undefined;

    function recentRunsFor(
      repo: string,
      workflow: string,
    ): Promise<Reading<readonly ListedRun[] | undefined>> {
      const key = `${repo.toLowerCase()}/${workflow.toLowerCase()}`;
      const existing = recentRuns.get(key);
      if (existing !== undefined) {
        return existing;
      }
      const reading = toReading(() => github.listRecentRuns({ repository: repo, workflow }));
      recentRuns.set(key, reading);
      return reading;
    }

    function orgActive(): Promise<OrgActiveStatus> | undefined {
      if (config.maxActiveTotal === undefined) {
        return undefined;
      }
      orgActivePromise ??= (async () => {
        const workflows = uniqueBoundedWorkflows(config);
        const pairs = config.repositories.flatMap((repo) =>
          workflows.map((workflow) => ({ repository: repo, workflow })),
        );
        const results = await mapWithConcurrency(
          pairs,
          MAX_ORG_RUN_READ_CONCURRENCY,
          async (location) => ({
            location,
            reading: await recentRunsFor(location.repository, location.workflow),
          }),
        );
        return summarizeOrgActiveRuns(results, startedRuns, config.maxActiveTotal ?? 0);
      })();
      return orgActivePromise;
    }

    return {
      repository,
      apiBudget(): ReturnType<typeof readApiBudget> {
        apiBudget ??= readApiBudget();
        return apiBudget;
      },
      facts: readFacts(repository),
      recentRuns(workflow: string): Promise<Reading<readonly ListedRun[] | undefined>> {
        return recentRunsFor(repository, workflow);
      },
      orgActive,
    };
  }

  function countRuns(
    kind: BoundedRunKind,
    location: RunLocation,
    recentRuns: Reading<readonly ListedRun[] | undefined>,
    settings: BoundedRunSettings | ReadonlyRunSettings,
  ): {
    readonly activeRuns: Reading<number | undefined>;
    readonly activeRunIds: readonly number[];
  } {
    if (!recentRuns.known) {
      return { activeRuns: recentRuns, activeRunIds: [] };
    }
    const listed = recentRuns.value;
    if (listed === undefined) {
      return { activeRuns: { known: true, value: undefined }, activeRunIds: [] };
    }
    const started = startedRuns.countUnfinished(location, listed);
    const allActiveListed = listed.filter((run) => !isRunCompleted(run));
    const activeListed = allActiveListed.filter((run) =>
      matchesBoundedRunMode({
        kind,
        title: run.title,
        recordedKind: run.id === undefined ? undefined : started.recordedKindByRunId.get(run.id),
      }),
    );
    const count = activeListed.length + started.unlistedForKind[kind];
    if (allActiveListed.length >= MAX_COUNTED_RUNS && count < settings.maxActivePerRepository) {
      return {
        activeRuns: {
          known: false,
          detail: `The newest ${MAX_COUNTED_RUNS} runs are all active, so active runs for this mode may be incomplete.`,
        },
        activeRunIds: [],
      };
    }
    const activeRunIds = dedupeRunIds([
      ...activeListed.flatMap((run) => (run.id === undefined ? [] : [run.id])),
      ...started.unlistedIdsForKind[kind],
    ]);
    return { activeRuns: { known: true, value: count }, activeRunIds };
  }

  async function checkBoundedRun(
    kind: BoundedRunKind,
    settings: BoundedRunSettings | ReadonlyRunSettings,
    readings: ReturnType<typeof startReading>,
    usesContextRepositories: boolean,
  ): Promise<{
    readonly refusals: readonly Refusal[];
    readonly activeRuns: Reading<number | undefined>;
  }> {
    const { repository } = readings;
    const { workflow } = settings;
    const [apiBudget, facts, recentRuns] = await Promise.all([
      readReserveBudget(readings.apiBudget),
      readings.facts,
      readings.recentRuns(workflow),
    ]);
    const { activeRuns, activeRunIds } = countRuns(
      kind,
      { repository, workflow },
      recentRuns,
      settings,
    );
    const request = {
      usesContextRepositories,
      apiReserve: config.apiReserve,
      apiBudget,
      facts,
      activeRuns,
      activeRunIds,
      maxActiveRuns: settings.maxActivePerRepository,
      publicStartsEnabled: config.publicStartsEnabled,
    };
    switch (kind) {
      case "readonlyRun":
        return {
          refusals: findReadonlyRunRefusals({
            ...request,
            visibility: await readVisibility(repository, facts),
          }),
          activeRuns,
        };
      case "draftPrRun":
        return { refusals: findDraftPrRunRefusals(request), activeRuns };
    }
  }

  async function checkOrgActiveRuns(
    readings: ReturnType<typeof startReading>,
  ): Promise<readonly Refusal[]> {
    const orgStatus = await readings.orgActive();
    return orgStatus === undefined || config.maxActiveTotal === undefined
      ? []
      : findOrgActiveRunRefusals({ ...orgStatus, maxActiveTotal: config.maxActiveTotal });
  }

  function assertOptedIn(action: GatedAction, repository: string, optedIn: boolean): void {
    assertNoRefusals(action, repository, optedIn ? [] : [NOT_ENABLED_REFUSAL]);
  }

  return {
    async describe(repository) {
      const readings = startReading(repository);
      const judge = async (
        kind: BoundedRunKind,
      ): Promise<{ readonly verdict: PlacementVerdict; readonly runLimit: ActiveRunLimits }> => {
        const settings = config[kind];
        if (settings === undefined) {
          return { verdict: { allowed: false, reasons: [NOT_ENABLED_REFUSAL] }, runLimit: {} };
        }
        const [{ refusals, activeRuns }, orgRefusals] = await Promise.all([
          checkBoundedRun(kind, settings, readings, false),
          checkOrgActiveRuns(readings),
        ]);
        const reasons = [...refusals, ...orgRefusals];
        return {
          verdict: { allowed: reasons.length === 0, reasons },
          runLimit: { [kind]: toActiveRunLimit(activeRuns, settings.maxActivePerRepository) },
        };
      };
      const [facts, readonlyRun, draftPrRun, orgStatus, apiBudget] = await Promise.all([
        readings.facts,
        judge("readonlyRun"),
        judge("draftPrRun"),
        readings.orgActive(),
        readings.apiBudget(),
      ]);
      return {
        repository,
        contextRepositoriesAllowed: facts.known ? facts.value.crossRepositoryRead : null,
        readonlyRun: readonlyRun.verdict,
        draftPrRun: draftPrRun.verdict,
        activeRunLimits: {
          ...readonlyRun.runLimit,
          ...draftPrRun.runLimit,
          ...(orgStatus === undefined || config.maxActiveTotal === undefined
            ? {}
            : {
                allRepositories: toActiveRunLimit(orgStatus.orgActiveRuns, config.maxActiveTotal),
              }),
        },
        rateLimits: apiBudget.known ? { rest: apiBudget.value } : null,
      };
    },

    async authorizeBoundedRun(kind, { repository, usesContextRepositories }) {
      const settings = config[kind];
      if (settings === undefined) {
        throw createDenial(kind, repository, [NOT_ENABLED_REFUSAL]);
      }
      const readings = startReading(repository);
      const { refusals, activeRuns } = await checkBoundedRun(
        kind,
        settings,
        readings,
        usesContextRepositories,
      );
      assertNoRefusals(kind, repository, refusals);
      assertNoRefusals(kind, repository, await checkOrgActiveRuns(readings));
      return { settings, activeRuns: activeRuns.known ? activeRuns.value : undefined };
    },

    recordBoundedRun(kind, location, runId) {
      startedRuns.record(location, { kind, runId });
    },

    async authorizeOtherRun({ repository, usesContextRepositories }) {
      assertOptedIn("otherRun", repository, allowDispatch);
      const [apiBudget, facts] = await Promise.all([readReserveBudget(), readFacts(repository)]);
      assertNoRefusals(
        "otherRun",
        repository,
        findOtherRunRefusals({
          usesContextRepositories,
          apiReserve: config.apiReserve,
          apiBudget,
          facts: config.factsCommand === undefined ? undefined : facts,
        }),
      );
    },

    async authorizeIssue(repository) {
      assertOptedIn("issue", repository, allowDispatch);
      const apiBudget = await readReserveBudget();
      assertNoRefusals(
        "issue",
        repository,
        findReserveRefusals({ apiReserve: config.apiReserve, apiBudget }),
      );
    },

    authorizeCancel(repository) {
      assertOptedIn("cancelRun", repository, allowDispatch);
    },

    authorizeDelete(repository) {
      assertOptedIn("deleteRun", repository, allowDelete);
    },
  };
}
