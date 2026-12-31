import { ToolInputError } from "./refusals.ts";

interface ResolvedRoot {
  readonly path: string;
  readonly real?: boolean;
}

export interface ProjectFence {
  readonly roots: readonly string[];
  readonly unresolved: readonly number[];
  readonly count: number;
}

interface FenceVerdict {
  readonly allowed?: boolean;
  readonly projectDir?: string;
}

export interface FenceConfig {
  readonly allowedProjectRoots?: readonly string[];
  readonly environments: Readonly<
    Record<string, { readonly allowedProjectRoots?: readonly string[] }>
  >;
}

export type FenceResolver = (root: string) => ResolvedRoot | undefined;
export type FenceCheck = (roots: readonly string[]) => FenceVerdict | undefined;

export function resolveFences(
  config: FenceConfig,
  resolve?: FenceResolver,
): Map<string, ProjectFence> {
  const fences = new Map<string, ProjectFence>();
  for (const [name, entry] of Object.entries(config.environments)) {
    const listed = entry.allowedProjectRoots ?? config.allowedProjectRoots;
    if (listed === undefined) {
      continue;
    }
    const resolved = listed.map((root) => resolve?.(root));
    fences.set(
      name,
      Object.freeze({
        roots: Object.freeze(
          resolved
            .filter((root): root is ResolvedRoot => root !== undefined)
            .map((root) => root.path),
        ),
        unresolved: Object.freeze(
          resolved.flatMap((root, index) => (Object.is(root?.real, false) ? [index + 1] : [])),
        ),
        count: listed.length,
      }),
    );
  }
  return fences;
}

export function fenceRefusal(
  environment: string,
  fence: ProjectFence | undefined,
  inside?: FenceCheck,
): ToolInputError | undefined {
  if (fence === undefined) {
    return undefined;
  }
  const refuse = (why: string): ToolInputError =>
    new ToolInputError(`${why}, so nothing was sent`, { code: "project-not-allowed", environment });
  if (fence.roots.length === 0) {
    return refuse(
      `none of the ${fence.count} allowedProjectRoots environment ${environment} lists can be compared on this machine, so it refuses every call`,
    );
  }
  const verdict = inside?.(fence.roots);
  if (Object.is(verdict?.allowed, true)) {
    return undefined;
  }
  const where =
    verdict?.projectDir === undefined
      ? "the project directory"
      : `the project directory ${verdict.projectDir}`;
  return refuse(
    `${where} is not inside any of the ${fence.count} allowedProjectRoots environment ${environment} lists`,
  );
}

export function anyFenceRefusal(
  fences: ReadonlyMap<string, ProjectFence>,
  inside?: FenceCheck,
): ToolInputError | undefined {
  for (const [environment, fence] of fences) {
    const refusal = fenceRefusal(environment, fence, inside);
    if (refusal !== undefined) {
      return refusal;
    }
  }
  return undefined;
}
