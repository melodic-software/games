import { CATALOG, OutcomeError } from "../kernel/policy/outcomes.ts";
import { ToolInputError } from "../kernel/policy/refusals.ts";
import type { ToolRegistry } from "../kernel/policy/tool-registry.ts";
import { describeError } from "../kernel/session/session.ts";
import {
  CAPABILITIES,
  ERROR_CODES,
  META_VERSION,
  RpcError,
  type SkillsSource,
  SUPPORTED_VERSIONS,
  toolError,
} from "./protocol.ts";

export function formatToolFailure(
  name: string,
  error: unknown,
  notes: Readonly<Record<string, unknown>>,
  log: (line: string) => void,
) {
  const refused = (message: string, refusal?: Readonly<Record<string, unknown>>) =>
    toolError(message, refusal === undefined ? undefined : { ...refusal, ...notes });
  if (error instanceof ToolInputError) {
    if (error.cause !== undefined) {
      log(`sql-server: event=policy-check-failed tool=${name} error=${describeError(error.cause)}`);
    }
    return refused(error.message, error.refusal as unknown as Record<string, unknown>);
  }
  const message = `the ${name} call failed: ${error instanceof Error ? error.message : String(error)}`;
  if (error instanceof OutcomeError) {
    return refused(message, error.refusal as unknown as Record<string, unknown>);
  }
  const shape =
    typeof error === "object" && error !== null
      ? (error as { readonly outcome?: unknown; readonly environment?: unknown })
      : {};
  const outcomeKey = typeof shape.outcome === "string" ? shape.outcome : "";
  const code = Object.hasOwn(CATALOG, outcomeKey) ? outcomeKey : "internal";
  if (code === "internal") {
    log(`sql-server: event=internal-error tool=${name} error=${describeError(error)}`);
  }
  const environment =
    typeof shape.environment === "string" ? { environment: shape.environment } : {};
  return refused(message, { code, ...environment, next: CATALOG[code] });
}

export function readOnlyMethod(
  method: string,
  params: Record<string, unknown>,
  {
    modern,
    complete,
    cacheable,
    registry,
    skills,
  }: {
    readonly modern: boolean;
    readonly complete: (result: Record<string, unknown>) => Record<string, unknown>;
    readonly cacheable: (result: Record<string, unknown>) => Record<string, unknown>;
    readonly registry: ToolRegistry;
    readonly skills: SkillsSource;
  },
): Record<string, unknown> {
  const modernOnly = (): void => {
    if (!modern) {
      throw new RpcError(ERROR_CODES.methodNotFound, `Method not found: ${method}`);
    }
  };
  switch (method) {
    case "server/discover":
      if (!modern) {
        throw new RpcError(ERROR_CODES.invalidParams, `_meta is missing ${META_VERSION}`);
      }
      return cacheable({ supportedVersions: SUPPORTED_VERSIONS, capabilities: CAPABILITIES });
    case "ping":
      return complete({});
    case "tools/list":
      return cacheable({ tools: registry.tools });
    case "resources/list":
      return cacheable({ resources: skills.resources });
    case "resources/templates/list":
      return cacheable({ resourceTemplates: [] });
    case "resources/read": {
      const contents = skills.read(params.uri);
      if (contents === undefined) {
        throw new RpcError(
          modern ? ERROR_CODES.invalidParams : ERROR_CODES.resourceNotFound,
          "Resource not found",
        );
      }
      return cacheable({ contents: [contents] });
    }
    case "skills/list":
      modernOnly();
      return cacheable({ skills: skills.skills });
    case "skills/get": {
      modernOnly();
      const skill = skills.get(params.uri);
      if (skill === undefined) {
        throw new RpcError(ERROR_CODES.invalidParams, "Skill not found");
      }
      return cacheable({ skill });
    }
    default:
      throw new RpcError(ERROR_CODES.methodNotFound, `Method not found: ${method}`);
  }
}
