import rawDefaults from "./defaults.json" with { type: "json" };

export interface RedactorPolicy {
  readonly format: "redactor-policy";
  readonly version: 1;
  readonly placeholderTemplate: string;
  readonly secrets: {
    readonly enabled: boolean;
    readonly minEntropy: number;
    readonly disabledRuleIds: readonly string[];
  };
  readonly pii: {
    readonly enabled: boolean;
    readonly homePaths: boolean;
    readonly emails: boolean;
    readonly privateIps: boolean;
    readonly privateHosts: boolean;
  };
  readonly ocr: { readonly fps: number; readonly maxFrames: number; readonly language: string };
}

const LANGUAGE_RE = /^[a-z]{3}(?:\+[a-z]{3})*$/;
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const section = (raw: Record<string, unknown>, k: string): Record<string, unknown> =>
  isObj(raw[k]) ? raw[k] : {};

function boolOf(v: unknown, fb: boolean, name: string): boolean {
  const actual = v === undefined ? fb : v;
  if (typeof actual !== "boolean") {
    throw new Error(`${name} must be a boolean`);
  }
  return actual;
}

interface NumBounds {
  readonly min: number;
  readonly max: number;
  readonly int?: boolean;
}

function numIn(v: unknown, fb: number, bounds: NumBounds, name: string): number {
  const actual = v === undefined ? fb : v;
  const { min, max, int = false } = bounds;
  if (
    typeof actual !== "number" ||
    !Number.isFinite(actual) ||
    actual < min ||
    actual > max ||
    (int && !Number.isInteger(actual))
  ) {
    throw new Error(`${name} must be a ${int ? "integer" : "number"} in [${min}, ${max}]`);
  }
  return actual;
}

export const defaultPolicy = (): RedactorPolicy => parsePolicy(rawDefaults);

export function parsePolicy(raw: unknown): RedactorPolicy {
  if (!isObj(raw)) {
    throw new Error("redactor policy must be a JSON object");
  }
  const b = rawDefaults as RedactorPolicy;
  const [s, p, o] = [section(raw, "secrets"), section(raw, "pii"), section(raw, "ocr")];
  const template =
    raw.placeholderTemplate === undefined ? b.placeholderTemplate : raw.placeholderTemplate;
  if (typeof template !== "string" || template.trim().length < 3) {
    throw new Error("placeholderTemplate must be a string with length >= 3");
  }
  const disabledRaw = s.disabledRuleIds ?? b.secrets.disabledRuleIds;
  if (
    !Array.isArray(disabledRaw) ||
    disabledRaw.some((x) => typeof x !== "string" || x.length === 0)
  ) {
    throw new Error("secrets.disabledRuleIds must be an array of non-empty strings");
  }
  const language = o.language === undefined ? b.ocr.language : o.language;
  if (typeof language !== "string" || !LANGUAGE_RE.test(language)) {
    throw new Error('ocr.language must match 3-letter ISO codes (e.g. "eng")');
  }
  return {
    format: "redactor-policy",
    version: 1,
    placeholderTemplate: template.trim(),
    secrets: {
      enabled: boolOf(s.enabled, b.secrets.enabled, "secrets.enabled"),
      minEntropy: numIn(
        s.minEntropy,
        b.secrets.minEntropy,
        { min: 0, max: 8 },
        "secrets.minEntropy",
      ),
      disabledRuleIds: [...new Set(disabledRaw as string[])],
    },
    pii: {
      enabled: boolOf(p.enabled, b.pii.enabled, "pii.enabled"),
      homePaths: boolOf(p.homePaths, b.pii.homePaths, "pii.homePaths"),
      emails: boolOf(p.emails, b.pii.emails, "pii.emails"),
      privateIps: boolOf(p.privateIps, b.pii.privateIps, "pii.privateIps"),
      privateHosts: boolOf(p.privateHosts, b.pii.privateHosts, "pii.privateHosts"),
    },
    ocr: {
      fps: numIn(o.fps, b.ocr.fps, { min: 0.01, max: 10 }, "ocr.fps"),
      maxFrames: numIn(
        o.maxFrames,
        b.ocr.maxFrames,
        { min: 1, max: 200, int: true },
        "ocr.maxFrames",
      ),
      language,
    },
  };
}
