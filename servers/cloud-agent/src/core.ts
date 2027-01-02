import {
  assertPositiveInt,
  buildGitHubResourceUrl,
  createDiskEtagCache,
  DiagnosticError,
  formatDiagnosticError,
  nodeExecPort,
} from "@melodic-software/github-cli";

import {
  assertRepositoryAllowed,
  assertWorkflowAllowed,
  CONSOLE_WRITE_ROUTING,
  DEFAULT_CONSOLE_WRITE_ROUTING,
} from "./config.ts";
import { createHttpConsolePort } from "./console-port.ts";
import {
  type CloudAgentService,
  type CreateCloudAgentServiceOptions,
  DEFAULT_REF,
} from "./core-types.ts";
import {
  assertValidBranch,
  assertValidClosesIssue,
  assertValidRef,
  injectIssueNumberInput,
  planDelegateDispatch,
  sanitizeInputs,
  validateDelegateInput,
} from "./core-validation.ts";
import {
  applyBoundedRunMode,
  type BoundedRunKind,
  buildTaskInputs,
  planContextDispatch,
  resolveContextDispatchInputs,
} from "./dispatch-context.ts";
import {
  CloudAgentError,
  describeConsoleFallbackReason,
  isConsoleUnreachableError,
} from "./errors.ts";
import { createGhGitHubPort } from "./github-port.ts";
import { createKeyedQueue } from "./keyed-queue.ts";
import { findOverlappingWork } from "./overlapping-work.ts";
import { createPlacementGate } from "./placement-gate.ts";
import type {
  CloudAgentTransport,
  ConsolePort,
  DispatchWorkflowResult,
  GitHubPort,
} from "./port-types.ts";

export type {
  CloudAgentService,
  CloudRunActionInput,
  CloudStatusResult,
  CloudTargetsSummary,
  CreateCloudAgentServiceOptions,
  DelegateCloudIssueInput,
  DelegateCloudIssueResult,
  DispatchCloudWorkflowInput,
  GetCloudStatusInput,
  StartCloudRunInput,
  StartCloudRunResult,
} from "./core-types.ts";

const UNKNOWN_RUN_NOTE = "The run started but its ID is unknown. Do not start it again.";
const ORG_START_QUEUE_KEY = "__org__";

async function withConsoleFallback<T>(options: {
  readonly consolePort: ConsolePort | undefined;
  readonly runConsole: (port: ConsolePort) => Promise<T>;
  readonly runGitHub: () => Promise<T>;
}): Promise<{
  readonly value: T;
  readonly transport: CloudAgentTransport;
  readonly fallbackReason?: string | undefined;
}> {
  if (options.consolePort === undefined) {
    return { value: await options.runGitHub(), transport: "github" };
  }
  try {
    return { value: await options.runConsole(options.consolePort), transport: "console" };
  } catch (error) {
    if (!isConsoleUnreachableError(error)) {
      throw error;
    }
    return {
      value: await options.runGitHub(),
      transport: "gh-fallback",
      fallbackReason: describeConsoleFallbackReason(error),
    };
  }
}

export function createCloudAgentService(
  options: CreateCloudAgentServiceOptions,
): CloudAgentService {
  const { config } = options;
  const github: GitHubPort =
    options.github ??
    createGhGitHubPort({
      exec: options.exec,
      ghCommand: config.ghCommand,
      defaultTimeoutMs: config.defaultTimeoutMs,
      etagCache: createDiskEtagCache(),
    });
  const usesConsole =
    (config.consoleWriteRouting ?? DEFAULT_CONSOLE_WRITE_ROUTING) ===
    CONSOLE_WRITE_ROUTING.consoleFirst;
  const configuredConsole = (): ConsolePort | undefined =>
    config.consoleUrl === undefined
      ? undefined
      : createHttpConsolePort({
          baseUrl: config.consoleUrl,
          fetchImpl: options.fetchImpl,
          defaultTimeoutMs: config.defaultTimeoutMs,
          probeTimeoutMs: config.consoleProbeTimeoutMs,
        });
  const consolePort = usesConsole ? (options.console ?? configuredConsole()) : undefined;
  const gate = createPlacementGate({
    config,
    allowDispatch: options.allowDispatch ?? false,
    allowDelete: options.allowDelete ?? false,
    github,
    exec: options.exec ?? nodeExecPort,
    log: options.log,
    clock: options.clock,
  });
  const runInTurn = createKeyedQueue();

  async function dispatchResolvedWorkflow(request: {
    readonly repository: string;
    readonly workflow: string;
    readonly ref: string;
    readonly inputs: Record<string, string>;
  }): Promise<DispatchWorkflowResult> {
    const resolved = await withConsoleFallback({
      consolePort,
      runConsole: (port) => port.dispatchWorkflow(request),
      runGitHub: () => github.dispatchWorkflow(request),
    });
    return {
      ...resolved.value,
      transport: resolved.transport,
      ...(resolved.fallbackReason === undefined ? {} : { fallbackReason: resolved.fallbackReason }),
    };
  }

  async function dispatchBoundedRun(
    kind: BoundedRunKind,
    request: Parameters<typeof dispatchResolvedWorkflow>[0],
  ): Promise<number | undefined> {
    try {
      const { workflowRunId } = await dispatchResolvedWorkflow(request);
      gate.recordBoundedRun(kind, request, workflowRunId);
      return workflowRunId;
    } catch (error) {
      if (error instanceof DiagnosticError && error.noEffect) {
        throw error;
      }
      gate.recordBoundedRun(kind, request, undefined);
      options.log?.(`A cloud-agent start has no answer: ${formatDiagnosticError(error).error}`);
      throw new CloudAgentError(
        "UPSTREAM_FAILED",
        `The run on ${request.repository} may have started, but no clear answer came back.`,
        `Look for it at https://github.com/${request.repository}/actions before you start it again.`,
        { cause: error },
      );
    }
  }

  async function applyIssueMetadata(options: {
    readonly repository: string;
    readonly issueNumber: number;
    readonly parentIssueNumber: number | undefined;
    readonly triggerLabels: readonly string[];
  }): Promise<boolean> {
    let linkedSubIssue = false;
    if (options.parentIssueNumber !== undefined) {
      await github.linkSubIssue({
        repository: options.repository,
        parentIssueNumber: options.parentIssueNumber,
        childIssueNumber: options.issueNumber,
      });
      linkedSubIssue = true;
    }
    if (options.triggerLabels.length > 0) {
      await github.addIssueLabels({
        repository: options.repository,
        issueNumber: options.issueNumber,
        labels: options.triggerLabels,
      });
    }
    return linkedSubIssue;
  }

  const service: CloudAgentService = {
    listTargets() {
      return {
        source: config.source,
        ...(config.configPath === undefined ? {} : { configPath: config.configPath }),
        repositories: config.repositories,
        allowedWorkflows: config.allowedWorkflows,
        consoleConfigured: consolePort !== undefined,
      };
    },

    async describeTarget(input) {
      return gate.describe(assertRepositoryAllowed(config, input.repository));
    },

    async startBoundedRun(kind, input) {
      const repository = assertRepositoryAllowed(config, input.repository);
      const branch = input.branch === undefined ? undefined : assertValidBranch(input.branch);
      const closesIssue =
        input.closesIssue === undefined
          ? undefined
          : assertValidClosesIssue(kind, input.closesIssue);
      const context = planContextDispatch({
        targetRepository: repository,
        contextRepos: input.contextRepos,
        baseInputs: sanitizeInputs(
          buildTaskInputs({ title: input.title, task: input.task, branch, closesIssue }),
        ),
      });
      for (const contextRepository of context.contextRepositories) {
        assertRepositoryAllowed(config, contextRepository);
      }
      const queueKey = config.maxActiveTotal === undefined ? repository : ORG_START_QUEUE_KEY;
      const { runId, buildingWork } = await runInTurn(queueKey, async () => {
        const { settings, activeRuns } = await gate.authorizeBoundedRun(kind, {
          repository,
          usesContextRepositories: context.contextRepositories.length > 0,
        });
        const { workflow, capability, verifyMode } = settings;
        const inputs = await resolveContextDispatchInputs(context, github);
        const buildingWork =
          kind === "draftPrRun"
            ? {
                otherActiveDraftPrRuns: activeRuns,
                lookup: findOverlappingWork(github, { repository, task: input.task }),
              }
            : undefined;
        const runId = await dispatchBoundedRun(kind, {
          repository,
          workflow,
          ref: DEFAULT_REF,
          inputs: applyBoundedRunMode({ kind, capability, inputs, verifyMode }),
        });
        return { runId, buildingWork };
      });
      return {
        repository,
        ...(runId === undefined
          ? { note: UNKNOWN_RUN_NOTE }
          : { runId, url: buildGitHubResourceUrl(repository, "run", runId) }),
        ...(buildingWork === undefined
          ? {}
          : {
              otherActiveDraftPrRuns: buildingWork.otherActiveDraftPrRuns,
              overlappingWork: await buildingWork.lookup,
            }),
      };
    },

    async dispatchWorkflow(input) {
      const repository = assertRepositoryAllowed(config, input.repository);
      const workflow = assertWorkflowAllowed(config, input.workflow);
      const ref = assertValidRef(input.ref ?? DEFAULT_REF);
      const context = planContextDispatch({
        targetRepository: repository,
        contextRepos: input.contextRepos,
        prefetchUrls: input.prefetchUrls,
        baseInputs: sanitizeInputs(input.inputs),
      });
      await gate.authorizeOtherRun({
        repository,
        usesContextRepositories: context.contextRepositories.length > 0,
      });
      const inputs = await resolveContextDispatchInputs(context, github);
      return dispatchResolvedWorkflow({ repository, workflow, ref, inputs });
    },

    async delegateIssue(input) {
      const validated = validateDelegateInput(config, input);
      const plan =
        validated.workflow === undefined
          ? undefined
          : planDelegateDispatch(validated.repository, validated.workflow, input);
      if (plan === undefined && validated.triggerLabels.length === 0) {
        await gate.authorizeIssue(validated.repository);
      } else {
        await gate.authorizeOtherRun({
          repository: validated.repository,
          usesContextRepositories: (plan?.context.contextRepositories.length ?? 0) > 0,
        });
      }
      const prepared =
        plan === undefined
          ? undefined
          : { ...plan, inputs: await resolveContextDispatchInputs(plan.context, github) };

      const issue = await github.createIssue({
        repository: validated.repository,
        title: validated.title,
        body: input.body,
        labels: validated.labels,
      });

      const linkedSubIssue = await applyIssueMetadata({
        repository: validated.repository,
        issueNumber: issue.number,
        parentIssueNumber: validated.parentIssueNumber,
        triggerLabels: validated.triggerLabels,
      });

      const dispatch =
        prepared === undefined
          ? undefined
          : await dispatchResolvedWorkflow({
              repository: validated.repository,
              workflow: prepared.workflow,
              ref: prepared.ref,
              inputs: injectIssueNumberInput(prepared.inputs, issue.number, prepared.issueKey),
            });

      return {
        repository: validated.repository,
        issue,
        ...(validated.parentIssueNumber === undefined
          ? {}
          : { parentIssueNumber: validated.parentIssueNumber }),
        linkedSubIssue,
        triggerLabels: validated.triggerLabels,
        ...(dispatch === undefined ? {} : { dispatch }),
      };
    },

    async getStatus(input) {
      const repository = assertRepositoryAllowed(config, input.repository);
      const id = assertPositiveInt(input.id, `${input.kind} id`);
      switch (input.kind) {
        case "issue":
          return {
            repository,
            kind: "issue",
            status: await github.getIssueStatus({ repository, issueNumber: id }),
          };
        case "pr":
          return {
            repository,
            kind: "pr",
            status: await github.getPrStatus({ repository, prNumber: id }),
          };
        case "run":
          return {
            repository,
            kind: "run",
            status: await github.getRunStatus({ repository, runId: id }),
          };
      }
    },

    async cancelRun(input) {
      const repository = assertRepositoryAllowed(config, input.repository);
      const runId = assertPositiveInt(input.runId, "runId");
      gate.authorizeCancel(repository);
      const resolved = await withConsoleFallback({
        consolePort,
        runConsole: (port) => port.cancelRun({ repository, runId }),
        runGitHub: () => github.cancelRun({ repository, runId }),
      });
      return {
        repository,
        runId,
        via: resolved.transport === "console" ? "console" : "github",
        transport: resolved.transport,
        ...(resolved.fallbackReason === undefined
          ? {}
          : { fallbackReason: resolved.fallbackReason }),
        cancelled: true,
      };
    },

    async deleteRun(input) {
      const repository = assertRepositoryAllowed(config, input.repository);
      const runId = assertPositiveInt(input.runId, "runId");
      gate.authorizeDelete(repository);
      const resolved = await withConsoleFallback({
        consolePort,
        runConsole: (port) => port.deleteRun({ repository, runId }),
        runGitHub: () => github.deleteRun({ repository, runId }),
      });
      return {
        repository,
        runId,
        via: resolved.transport === "console" ? "console" : "github",
        transport: resolved.transport,
        ...(resolved.fallbackReason === undefined
          ? {}
          : { fallbackReason: resolved.fallbackReason }),
        deleted: true,
      };
    },
  };

  return service;
}

export { CloudAgentError, type CloudAgentErrorCode } from "./errors.ts";
