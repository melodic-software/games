import {
  installBodyOf,
  normalizeInstallHint,
  requireCleanField,
  sanitizeText,
} from "./preflight-text.ts";

export const EXIT_PRECONDITION = 2;

export type CapabilityMode =
  "required_fail_fast" | "preferred_graceful_degrade" | "opt_in_fail_fast";

export interface ProbeResult {
  readonly available: boolean;
  readonly version?: string | undefined;
  readonly resolvedPath?: string | undefined;
  readonly detail?: string | undefined;
}

export type DependencyProbe = () => ProbeResult | Promise<ProbeResult>;

interface BaseDependencySpec {
  readonly id: string;
  readonly name: string;
  readonly purpose: string;
  readonly installHint: string;
  readonly probe: DependencyProbe;
}

export interface RequiredDependencySpec extends BaseDependencySpec {
  readonly mode: "required_fail_fast";
}

export interface OptInDependencySpec extends BaseDependencySpec {
  readonly mode: "opt_in_fail_fast";
  readonly invoked: boolean;
}

export interface PreferredDependencySpec extends BaseDependencySpec {
  readonly mode: "preferred_graceful_degrade";
  readonly fallback: string;
  readonly tradeOff: string;
}

export type DependencySpec = RequiredDependencySpec | OptInDependencySpec | PreferredDependencySpec;

export interface CapabilityAdvisory {
  readonly code: "preferred_unavailable";
  readonly preferred: string;
  readonly fallback: string;
  readonly reason: string;
  readonly tradeOff: string;
  readonly installHint: string;
}

export interface MissingDependency {
  readonly id: string;
  readonly name: string;
  readonly mode: "required_fail_fast" | "opt_in_fail_fast";
  readonly purpose: string;
  readonly reason: string;
  readonly installHint: string;
  readonly exitCode: typeof EXIT_PRECONDITION;
}

interface BaseCheck {
  readonly id: string;
  readonly name: string;
}

export type DependencyCheck =
  | (BaseCheck & {
      readonly mode: CapabilityMode;
      readonly status: "available";
      readonly version?: string | undefined;
      readonly resolvedPath?: string | undefined;
    })
  | (BaseCheck & { readonly mode: "opt_in_fail_fast"; readonly status: "skipped" })
  | (BaseCheck & {
      readonly mode: "preferred_graceful_degrade";
      readonly status: "degraded";
      readonly reason: string;
      readonly advisory: CapabilityAdvisory;
    })
  | (BaseCheck & {
      readonly mode: "required_fail_fast" | "opt_in_fail_fast";
      readonly status: "missing";
      readonly failure: MissingDependency;
    });

export type PreflightOutcome =
  | {
      readonly ok: true;
      readonly exitCode: 0;
      readonly checks: readonly DependencyCheck[];
      readonly missing: readonly [];
      readonly advisories: readonly CapabilityAdvisory[];
    }
  | {
      readonly ok: false;
      readonly exitCode: typeof EXIT_PRECONDITION;
      readonly checks: readonly DependencyCheck[];
      readonly missing: readonly MissingDependency[];
      readonly advisories: readonly CapabilityAdvisory[];
      readonly message: string;
    };

function validateSpecs(specs: readonly DependencySpec[]): void {
  const seenIds = new Set<string>();
  for (const spec of specs) {
    const id = requireCleanField(spec.id, "id", String(spec.id));
    if (seenIds.has(id)) {
      throw new Error(`Duplicate dependency spec id "${id}".`);
    }
    seenIds.add(id);
    requireCleanField(spec.name, "name", id);
    requireCleanField(spec.purpose, "purpose", id);
    const hint = requireCleanField(spec.installHint, "installHint", id);
    if (installBodyOf(hint).length === 0) {
      throw new Error(
        `Invalid dependency spec (${id}): "installHint" must include installation instructions.`,
      );
    }
    if (spec.mode === "preferred_graceful_degrade") {
      requireCleanField(spec.fallback, "fallback", id);
      requireCleanField(spec.tradeOff, "tradeOff", id);
    }
  }
}

function parseProbeResult(raw: unknown): ProbeResult {
  if (typeof raw !== "object" || raw === null) {
    return { available: false, detail: "probe returned a malformed result" };
  }
  const rec = raw as Record<string, unknown>;
  if (typeof rec.available !== "boolean") {
    return { available: false, detail: "probe returned a malformed result" };
  }
  const version = typeof rec.version === "string" ? sanitizeText(rec.version) : undefined;
  const resolvedPath =
    typeof rec.resolvedPath === "string" ? sanitizeText(rec.resolvedPath) : undefined;
  const detail = typeof rec.detail === "string" ? sanitizeText(rec.detail) : undefined;
  return {
    available: rec.available,
    ...(version ? { version } : {}),
    ...(resolvedPath ? { resolvedPath } : {}),
    ...(detail ? { detail } : {}),
  };
}

async function runProbeSafely(probe: DependencyProbe): Promise<ProbeResult> {
  try {
    return parseProbeResult(await probe());
  } catch (thrown) {
    const detail = sanitizeText(thrown instanceof Error ? thrown.message : String(thrown));
    return { available: false, detail: detail || "probe failed" };
  }
}

async function evaluateDependency(spec: DependencySpec): Promise<DependencyCheck> {
  if (spec.mode === "opt_in_fail_fast" && !spec.invoked) {
    return { id: spec.id, name: spec.name, mode: spec.mode, status: "skipped" };
  }
  const result = await runProbeSafely(spec.probe);
  if (result.available) {
    return {
      id: spec.id,
      name: spec.name,
      mode: spec.mode,
      status: "available",
      ...(result.version === undefined ? {} : { version: result.version }),
      ...(result.resolvedPath === undefined ? {} : { resolvedPath: result.resolvedPath }),
    };
  }
  const reason = result.detail || `${spec.name} is not available`;
  if (spec.mode === "preferred_graceful_degrade") {
    const advisory: CapabilityAdvisory = {
      code: "preferred_unavailable",
      preferred: spec.name,
      fallback: spec.fallback,
      reason,
      tradeOff: spec.tradeOff,
      installHint: spec.installHint,
    };
    return { id: spec.id, name: spec.name, mode: spec.mode, status: "degraded", reason, advisory };
  }
  const failure: MissingDependency = {
    id: spec.id,
    name: spec.name,
    mode: spec.mode,
    purpose: spec.purpose,
    reason,
    installHint: spec.installHint,
    exitCode: EXIT_PRECONDITION,
  };
  return { id: spec.id, name: spec.name, mode: spec.mode, status: "missing", failure };
}

export function formatMissingDependency(missing: MissingDependency): string {
  const qualifier = missing.mode === "opt_in_fail_fast" ? "opt-in" : "required";
  const reason = sanitizeText(missing.reason) || "unavailable";
  return `Missing ${qualifier} dependency "${sanitizeText(missing.name)}" (${sanitizeText(missing.purpose)}): ${reason}\n${normalizeInstallHint(missing.installHint)}`;
}

export function formatCapabilityAdvisory(advisory: CapabilityAdvisory): string {
  const reason = sanitizeText(advisory.reason) || "unavailable";
  return `advisory [${advisory.code}]: ${sanitizeText(advisory.preferred)} unavailable (${reason}); falling back to ${sanitizeText(advisory.fallback)}. Trade-off: ${sanitizeText(advisory.tradeOff)}. ${normalizeInstallHint(advisory.installHint)}`;
}

export async function runPreflight(specs: readonly DependencySpec[]): Promise<PreflightOutcome> {
  validateSpecs(specs);
  const checks: DependencyCheck[] = [];
  const missing: MissingDependency[] = [];
  const advisories: CapabilityAdvisory[] = [];
  for (const spec of specs) {
    const check = await evaluateDependency(spec);
    checks.push(check);
    if (check.status === "missing") {
      missing.push(check.failure);
    } else if (check.status === "degraded") {
      advisories.push(check.advisory);
    }
  }
  if (missing.length > 0) {
    return {
      ok: false,
      exitCode: EXIT_PRECONDITION,
      checks,
      missing,
      advisories,
      message: missing.map(formatMissingDependency).join("\n"),
    };
  }
  return { ok: true, exitCode: 0, checks, missing: [], advisories };
}
