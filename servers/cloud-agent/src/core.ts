import {
  assertPositiveInt,
  buildGitHubResourceUrl,
  DiagnosticError,
  formatDiagnosticError,
  nodeExecPort,
  type ResourceKind,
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
  DEFAULT_ARTIFACT_MAX_CHARS,
  DEFAULT_REF,
} from "./core-types.ts";
import {
  assertValidRef,
  formatArtifactTruncationGuidance,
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
import { createPlacementGate } from "./placement-gate.ts";
import type {
  CloudAgentTransport,
  ConsolePort,
  DispatchWorkflowResult,
  GitHubPort,
} from "./port-types.ts";

export {
  type CloudAgentService,
  type CloudRunActionInput,
  type CloudStatusResult,
  type CloudTargetsSummary,
  type CreateCloudAgentServiceOptions,
  DEFAULT_ARTIFACT_MAX_CHARS,
  type DelegateCloudIssueInput,
  type DelegateCloudIssueResult,
  type DispatchCloudWorkflowInput,
  type FetchCloudArtifactInput,
  type FetchCloudArtifactResult,
  type GetCloudStatusInput,
  type ListCloudArtifactsInput,
  type StartCloudRunInput,
  type StartCloudRunResult,
} from "./core-types.ts";

const UNKNOWN_RUN_NOTE = "The run started but its ID is unknown. Do not start it again.";
const ORG_START_QUEUE_KEY = "__org__";

async function withConsoleFallback<T>(options: {
  readonly consolePort: ConsolePort | undefined;
  readonly mutating?: boolean | undefined;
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
    if (!isConsoleUnreachableError(error, { mutating: options.mutating })) {
      throw error;
    }
    return {
      value: await options.runGitHub(),
      transport: "gh-fallback",
      fallbackReason: describeConsoleFallbackReason(error),
    };
  }
}

async function readRawArtifactContent(options: {
  readonly repository: string;
  readonly kind: ResourceKind;
  readonly id: number;
  readonly artifactId: number;
  readonly entry: string | undefined;
  readonly github: GitHubPort;
  readonly consolePort: ConsolePort | undefined;
}): Promise<{
  readonly content: string;
  readonly transport: CloudAgentTransport;
  readonly fallbackReason?: string | undefined;
}> {
  if (options.kind === "issue") {
    const content = await options.github.viewIssueArtifact({
      repository: options.repository,
      issueNumber: options.id,
      artifactNumber: options.artifactId,
    });
    return { content, transport: "github" };
  }
  if (options.kind === "pr") {
    const content = await options.github.viewPrArtifact({
      repository: options.repository,
      prNumber: options.id,
      artifactNumber: options.artifactId,
    });
    return { content, transport: "github" };
  }
  const fetchViaGitHub = async (): Promise<string> => {
    if (typeof options.github.fetchRunArtifactText !== "function") {
      throw new CloudAgentError(
        "PRECONDITION_FAILED",
        "Fetching Actions run artifact content requires consoleUrl or GitHub run-artifact download support.",
        `Download directly via "gh run download ${options.id} -R ${options.repository}", configure loopback consoleUrl, or read issue/pr artifacts.`,
      );
    }
    return options.github.fetchRunArtifactText({
      repository: options.repository,
      runId: options.id,
      artifactId: options.artifactId,
      entry: options.entry,
    });
  };
  const resolved = await withConsoleFallback({
    consolePort: options.consolePort,
    runConsole: (port) =>
      port.fetchRunArtifactText({
        repository: options.repository,
        runId: options.id,
        artifactId: options.artifactId,
        entry: options.entry,
      }),
    runGitHub: fetchViaGitHub,
  });
  return {
    content: resolved.value,
    transport: resolved.transport,
    ...(resolved.fallbackReason === undefined ? {} : { fallbackReason: resolved.fallbackReason }),
  };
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
    });
  const consolePort: ConsolePort | undefined =
    options.console ??
    (config.consoleUrl === undefined
      ? undefined
      : createHttpConsolePort({
          baseUrl: config.consoleUrl,
          fetchImpl: options.fetchImpl,
          defaultTimeoutMs: config.defaultTimeoutMs,
          probeTimeoutMs: config.consoleProbeTimeoutMs,
        }));
  const writeConsolePort: ConsolePort | undefined =
    (config.consoleWriteRouting ?? DEFAULT_CONSOLE_WRITE_ROUTING) ===
    CONSOLE_WRITE_ROUTING.consoleFirst
      ? consolePort
      : undefined;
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
      consolePort: writeConsolePort,
      mutating: true,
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
      const context = planContextDispatch({
        targetRepository: repository,
        contextRepos: input.contextRepos,
        baseInputs: sanitizeInputs(buildTaskInputs(input.task)),
      });
      for (const contextRepository of context.contextRepositories) {
        assertRepositoryAllowed(config, contextRepository);
      }
      const queueKey = config.maxActiveTotal === undefined ? repository : ORG_START_QUEUE_KEY;
      const runTests = kind === "readonlyRun" && Boolean(input.runTests);
      const runId = await runInTurn(queueKey, async () => {
        const { workflow, capability, verifyMode } = await gate.authorizeBoundedRun(kind, {
          repository,
          usesContextRepositories: context.contextRepositories.length > 0,
          runTests,
        });
        const inputs = await resolveContextDispatchInputs(context, github);
        return dispatchBoundedRun(kind, {
          repository,
          workflow,
          ref: DEFAULT_REF,
          inputs: applyBoundedRunMode({
            kind,
            capability,
            inputs,
            verifyMode: runTests ? verifyMode : undefined,
          }),
        });
      });
      return runId === undefined
        ? { repository, note: UNKNOWN_RUN_NOTE }
        : { repository, runId, url: buildGitHubResourceUrl(repository, "run", runId) };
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

    async listArtifacts(input) {
      const repository = assertRepositoryAllowed(config, input.repository);
      const id = assertPositiveInt(input.id, `${input.kind} id`);
      switch (input.kind) {
        case "issue":
          return github.listIssueArtifacts({ repository, issueNumber: id });
        case "pr":
          return github.listPrArtifacts({ repository, prNumber: id });
        case "run": {
          const resolved = await withConsoleFallback({
            consolePort,
            runConsole: (port) => port.listRunArtifacts({ repository, runId: id }),
            runGitHub: () => github.listRunArtifacts({ repository, runId: id }),
          });
          return resolved.value;
        }
      }
    },

    async fetchArtifact(input) {
      const repository = assertRepositoryAllowed(config, input.repository);
      const id = assertPositiveInt(input.id, `${input.kind} id`);
      const artifactId = assertPositiveInt(input.artifactId, "artifactId");
      const maxChars =
        input.maxChars === undefined
          ? DEFAULT_ARTIFACT_MAX_CHARS
          : assertPositiveInt(input.maxChars, "maxChars");
      const raw = await readRawArtifactContent({
        repository,
        kind: input.kind,
        id,
        artifactId,
        entry: input.entry,
        github,
        consolePort,
      });
      const totalChars = raw.content.length;
      const totalBytes = Buffer.byteLength(raw.content, "utf8");
      const truncated = totalChars > maxChars;
      const content = truncated ? raw.content.slice(0, maxChars) : raw.content;
      const guidance = truncated
        ? formatArtifactTruncationGuidance({
            repository,
            kind: input.kind,
            id,
            maxChars,
            totalChars,
            totalBytes,
          })
        : undefined;
      return {
        repository,
        kind: input.kind,
        id,
        artifactId,
        content,
        truncated,
        totalChars,
        totalBytes,
        maxChars,
        transport: raw.transport,
        ...(raw.fallbackReason === undefined ? {} : { fallbackReason: raw.fallbackReason }),
        ...(guidance === undefined ? {} : { guidance }),
      };
    },

    async cancelRun(input) {
      const repository = assertRepositoryAllowed(config, input.repository);
      const runId = assertPositiveInt(input.runId, "runId");
      gate.authorizeCancel(repository);
      const resolved = await withConsoleFallback({
        consolePort: writeConsolePort,
        mutating: true,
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
        consolePort: writeConsolePort,
        mutating: true,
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
