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

export type DependencyCheck =
  | {
      readonly id: string;
      readonly name: string;
      readonly mode: CapabilityMode;
      readonly status: "available";
      readonly version?: string | undefined;
      readonly resolvedPath?: string | undefined;
    }
  | {
      readonly id: string;
      readonly name: string;
      readonly mode: "opt_in_fail_fast";
      readonly status: "skipped";
    }
  | {
      readonly id: string;
      readonly name: string;
      readonly mode: "preferred_graceful_degrade";
      readonly status: "degraded";
      readonly reason: string;
      readonly advisory: CapabilityAdvisory;
    }
  | {
      readonly id: string;
      readonly name: string;
      readonly mode: "required_fail_fast" | "opt_in_fail_fast";
      readonly status: "missing";
      readonly failure: MissingDependency;
    };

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

function normalizeInstallHint(installHint: string): string {
  const trimmed = installHint.trim();
  return /^install:/i.test(trimmed) ? trimmed : `Install: ${trimmed}`;
}

async function runProbeSafely(probe: DependencyProbe): Promise<ProbeResult> {
  try {
    return await probe();
  } catch (thrown) {
    const detail = thrown instanceof Error ? thrown.message : String(thrown);
    return { available: false, detail: detail || "probe failed" };
  }
}

function unavailableReason(spec: DependencySpec, result: ProbeResult): string {
  const detail = result.detail?.trim();
  return detail && detail.length > 0 ? detail : `${spec.name} is not available`;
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
  const reason = unavailableReason(spec, result);
  if (spec.mode === "preferred_graceful_degrade") {
    const advisory: CapabilityAdvisory = {
      code: "preferred_unavailable",
      preferred: spec.name,
      fallback: spec.fallback,
      reason,
      tradeOff: spec.tradeOff,
      installHint: spec.installHint,
    };
    return {
      id: spec.id,
      name: spec.name,
      mode: spec.mode,
      status: "degraded",
      reason,
      advisory,
    };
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
  return {
    id: spec.id,
    name: spec.name,
    mode: spec.mode,
    status: "missing",
    failure,
  };
}

export function formatMissingDependency(missing: MissingDependency): string {
  const qualifier = missing.mode === "opt_in_fail_fast" ? "opt-in" : "required";
  return `Missing ${qualifier} dependency "${missing.name}" (${missing.purpose}): ${missing.reason}\n${normalizeInstallHint(missing.installHint)}`;
}

export function formatCapabilityAdvisory(advisory: CapabilityAdvisory): string {
  return `advisory [${advisory.code}]: ${advisory.preferred} unavailable (${advisory.reason}); falling back to ${advisory.fallback}. Trade-off: ${advisory.tradeOff}. ${normalizeInstallHint(advisory.installHint)}`;
}

export async function runPreflight(specs: readonly DependencySpec[]): Promise<PreflightOutcome> {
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

  return {
    ok: true,
    exitCode: 0,
    checks,
    missing: [],
    advisories,
  };
}
