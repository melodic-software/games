import {
  type CheckAnnotation,
  filterAnnotations,
  formatAnnotationsJsonl,
  parseAnnotationLevelsFlag,
  parseCheckAnnotations,
  sortAnnotations,
} from "../core/annotations.ts";
import { isValidCommitSha, parsePositiveIntFlag } from "../core/inputs.ts";
import type { AnnotationLevel } from "../core/policy.ts";
import {
  type CliRuntime,
  emitJson,
  failUsage,
  loadPolicy,
  parseStrictFlags,
  requireGh,
  requireRepoFlag,
} from "./cli-handlers.ts";
import { EXIT_PRECONDITION } from "./preflight.ts";

interface AnnotationsRequest {
  readonly repo: string;
  readonly prNumber?: number | undefined;
  readonly sha?: string | undefined;
  readonly levels: readonly AnnotationLevel[];
  readonly json: boolean;
  readonly jsonl: boolean;
}

async function parseAnnotationsRequest(
  args: readonly string[],
  rt: CliRuntime,
): Promise<AnnotationsRequest | undefined> {
  const flags = parseStrictFlags(args, {
    repo: { type: "string" },
    pr: { type: "string" },
    sha: { type: "string" },
    level: { type: "string" },
    jsonl: { type: "boolean", default: false },
    json: { type: "boolean", default: false },
    policy: { type: "string" },
  });
  const repo = requireRepoFlag(flags.repo, "annotations", rt);
  if (repo === undefined) {
    return undefined;
  }
  if (flags.json && flags.jsonl) {
    failUsage(rt, "annotations accepts either --json or --jsonl, not both");
    return undefined;
  }
  const hasPr = typeof flags.pr === "string";
  const hasSha = typeof flags.sha === "string";
  if (hasPr === hasSha) {
    failUsage(rt, "annotations requires exactly one of --pr <n> or --sha <sha>");
    return undefined;
  }
  const prNumber = hasPr ? parsePositiveIntFlag(flags.pr as string) : undefined;
  const sha = hasSha ? (flags.sha as string).trim() : undefined;
  if ((hasPr && prNumber === undefined) || (hasSha && !isValidCommitSha(sha ?? ""))) {
    failUsage(rt, "annotations requires positive --pr or valid 7-40 hex --sha");
    return undefined;
  }
  const policy = await loadPolicy(
    typeof flags.policy === "string" ? flags.policy : undefined,
    rt.policy,
  );
  const levels =
    typeof flags.level === "string"
      ? parseAnnotationLevelsFlag(flags.level)
      : policy.annotations.defaultLevels;
  if (levels === undefined) {
    failUsage(rt, "annotations --level must be comma-separated failure,warning,notice");
    return undefined;
  }
  return { repo, prNumber, sha, levels, json: Boolean(flags.json), jsonl: Boolean(flags.jsonl) };
}

export async function handleAnnotations(args: readonly string[], rt: CliRuntime): Promise<number> {
  const req = await parseAnnotationsRequest(args, rt);
  if (req === undefined || !(await requireGh(rt, req.json))) {
    return EXIT_PRECONDITION;
  }
  const headSha = req.sha ?? (await rt.checksRead.readPrHeadSha(req.repo, req.prNumber as number));
  const runs = await rt.checksRead.listCheckRuns(req.repo, headSha);
  const collected: CheckAnnotation[] = [];
  for (const run of runs) {
    if (run.annotationsCount > 0) {
      collected.push(
        ...parseCheckAnnotations(
          run.name,
          run.id,
          await rt.checksRead.listCheckAnnotations(req.repo, run.id),
        ),
      );
    }
  }
  const filtered = sortAnnotations(filterAnnotations(collected, new Set(req.levels)));
  if (req.jsonl) {
    rt.stdout(formatAnnotationsJsonl(filtered));
  } else if (req.json) {
    emitJson(rt, {
      repository: req.repo,
      headSha,
      levels: req.levels,
      count: filtered.length,
      annotations: filtered,
    });
  } else {
    for (const item of filtered) {
      rt.stdout(
        `${item.path}:${item.startLine} [${item.level}] ${item.checkName}: ${item.message}\n`,
      );
    }
  }
  return 0;
}
