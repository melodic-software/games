import rawDefaults from "./defaults.json" with { type: "json" };

export interface PullPolicy {
  readonly format: "transcript-pull-policy";
  readonly version: 1;
  readonly artifactPrefix: string;
  readonly maxArchiveBytes: number;
  readonly maxPlaintextBytes: number;
  readonly defaultKeyEnvVar: string;
  readonly defaultKeyPathEnvVar: string;
  readonly xdgKeyRelativePath: string;
  readonly listLimit: number;
  readonly commandTimeoutMs: number;
}

const PREFIX_RE = /^[a-z0-9][a-z0-9-]*-$/;
const ENV_NAME_RE = /^[A-Z][A-Z0-9_]*$/;
const XDG_REL_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

function requireInt(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
  label: string,
): number {
  const resolved = value === undefined ? fallback : value;
  if (
    typeof resolved !== "number" ||
    !Number.isInteger(resolved) ||
    resolved < min ||
    resolved > max
  ) {
    throw new Error(`${label} must be an integer in [${min}, ${max}]`);
  }
  return resolved;
}

function requirePattern(value: unknown, fallback: string, pattern: RegExp, label: string): string {
  const resolved = value === undefined ? fallback : value;
  if (typeof resolved !== "string" || !pattern.test(resolved)) {
    throw new Error(`${label} does not match expected pattern ${pattern.source}`);
  }
  return resolved;
}

export const defaultPolicy = (): PullPolicy => parsePolicy(rawDefaults);

export function parsePolicy(raw: unknown): PullPolicy {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("policy must be a JSON object");
  }
  const fields = raw as Record<string, unknown>;
  const base = rawDefaults as PullPolicy;
  if (fields.format !== undefined && fields.format !== "transcript-pull-policy") {
    throw new Error('policy.format must be "transcript-pull-policy"');
  }
  if (fields.version !== undefined && fields.version !== 1) {
    throw new Error("policy.version must be 1");
  }
  return {
    format: "transcript-pull-policy",
    version: 1,
    artifactPrefix: requirePattern(
      fields.artifactPrefix,
      base.artifactPrefix,
      PREFIX_RE,
      "artifactPrefix",
    ),
    maxArchiveBytes: requireInt(
      fields.maxArchiveBytes,
      base.maxArchiveBytes,
      1024,
      134_217_728,
      "maxArchiveBytes",
    ),
    maxPlaintextBytes: requireInt(
      fields.maxPlaintextBytes,
      base.maxPlaintextBytes,
      1024,
      536_870_912,
      "maxPlaintextBytes",
    ),
    defaultKeyEnvVar: requirePattern(
      fields.defaultKeyEnvVar,
      base.defaultKeyEnvVar,
      ENV_NAME_RE,
      "defaultKeyEnvVar",
    ),
    defaultKeyPathEnvVar: requirePattern(
      fields.defaultKeyPathEnvVar,
      base.defaultKeyPathEnvVar,
      ENV_NAME_RE,
      "defaultKeyPathEnvVar",
    ),
    xdgKeyRelativePath: requirePattern(
      fields.xdgKeyRelativePath,
      base.xdgKeyRelativePath,
      XDG_REL_RE,
      "xdgKeyRelativePath",
    ),
    listLimit: requireInt(fields.listLimit, base.listLimit, 1, 100, "listLimit"),
    commandTimeoutMs: requireInt(
      fields.commandTimeoutMs,
      base.commandTimeoutMs,
      1000,
      600_000,
      "commandTimeoutMs",
    ),
  };
}
