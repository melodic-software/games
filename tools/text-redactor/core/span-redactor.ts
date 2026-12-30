import { type BuiltinRule, PII_RULES, SECRET_RULES } from "./builtin-rules.ts";
import { defaultPolicy, type RedactorPolicy } from "./policy.ts";
import type {
  CompiledCatalog,
  FindingCategory,
  FindingSource,
  RedactionFinding,
  RedactionReport,
} from "./ports.ts";
import { loadDefaultCatalog, shannonEntropy } from "./rules-catalog.ts";

interface CandidateSpan {
  readonly ruleId: string;
  readonly category: FindingCategory;
  readonly source: FindingSource;
  start: number;
  end: number;
}

export interface RedactOptions {
  readonly policy?: RedactorPolicy;
  readonly catalog?: CompiledCatalog;
  readonly source?: FindingSource;
}

type Range = readonly [number, number];

const TRAILING = new Set(["'", '"', "`", ";", " ", "\t", "\r", "\n"]);

export function fingerprintSpan(ruleId: string, line: number, start: number, end: number): string {
  const payload = `${ruleId}:${line}:${start}:${end}`;
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < payload.length; i += 1) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(payload.charCodeAt(i))) * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, "0");
}

function placeholderRanges(text: string, template: string): readonly Range[] {
  const escaped = template.split("{ruleId}").map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const ranges: Range[] = [];
  for (const m of text.matchAll(new RegExp(escaped.join("[A-Za-z0-9._-]+"), "g"))) {
    if (m.index !== undefined && m[0].length > 0) {
      ranges.push([m.index, m.index + m[0].length]);
    }
  }
  return ranges;
}

const isContainedIn = (s: number, e: number, ranges: readonly Range[]): boolean =>
  ranges.some(([left, right]) => s >= left && e <= right);

function extractBounds(text: string, match: RegExpExecArray, group?: number): Range {
  const idx = match.indices;
  if (idx && group !== undefined && idx[group] !== undefined) {
    return idx[group];
  }
  if (idx && match.length === 2 && idx[1] !== undefined) {
    return idx[1];
  }
  let end = match.index + match[0].length;
  while (end > match.index && TRAILING.has(text[end - 1] ?? "")) {
    end -= 1;
  }
  return [match.index, end];
}

function collectRuleMatches(
  text: string,
  regex: RegExp,
  group: number | undefined,
  protectedRanges: readonly Range[],
  onMatch: (start: number, end: number) => void,
): void {
  regex.lastIndex = 0;
  for (let m = regex.exec(text); m !== null; m = regex.exec(text)) {
    const [start, end] = extractBounds(text, m, group);
    if (end > start && !isContainedIn(start, end, protectedRanges)) {
      onMatch(start, end);
    }
    if (m[0].length === 0) {
      regex.lastIndex += 1;
    }
  }
}

interface SecretScanInput {
  readonly text: string;
  readonly catalog: CompiledCatalog;
  readonly disabled: ReadonlySet<string>;
  readonly minEntropy: number;
  readonly protectedRanges: readonly Range[];
  readonly sourceOverride: FindingSource | undefined;
}

function collectSecretCandidates(input: SecretScanInput): CandidateSpan[] {
  const { text, catalog, disabled, minEntropy, protectedRanges, sourceOverride } = input;
  const out: CandidateSpan[] = [];
  const builtinSource = sourceOverride ?? "builtin";
  for (const rule of SECRET_RULES) {
    if (disabled.has(rule.id)) {
      continue;
    }
    collectRuleMatches(text, rule.regex, rule.group, protectedRanges, (start, end) => {
      out.push({ ruleId: rule.id, category: "secret", source: builtinSource, start, end });
    });
  }
  const lowered = text.toLowerCase();
  const catalogSource = sourceOverride ?? "catalog";
  for (const rule of catalog.rules) {
    const skipKeyword =
      rule.keywords.length > 0 && !rule.keywords.some((kw) => lowered.includes(kw));
    if (disabled.has(rule.id) || skipKeyword) {
      continue;
    }
    const threshold = rule.entropy ?? minEntropy;
    collectRuleMatches(text, rule.regex, rule.secretGroup, protectedRanges, (start, end) => {
      if (threshold <= 0 || shannonEntropy(text.slice(start, end)) >= threshold) {
        out.push({ ruleId: rule.id, category: "secret", source: catalogSource, start, end });
      }
    });
  }
  return out;
}

function collectPiiCandidates(
  text: string,
  pii: RedactorPolicy["pii"],
  disabled: ReadonlySet<string>,
  protectedRanges: readonly Range[],
  source: FindingSource,
): CandidateSpan[] {
  const out: CandidateSpan[] = [];
  const entries = Object.entries(PII_RULES) as [keyof typeof PII_RULES, BuiltinRule][];
  for (const [flag, rule] of entries) {
    if (!pii[flag] || disabled.has(rule.id)) {
      continue;
    }
    collectRuleMatches(text, rule.regex, rule.group, protectedRanges, (start, end) => {
      if (!rule.accept || rule.accept(text.slice(start, end), text, end)) {
        out.push({ ruleId: rule.id, category: "pii", source, start, end });
      }
    });
  }
  return out;
}

function mergeSpans(candidates: CandidateSpan[]): CandidateSpan[] {
  if (candidates.length <= 1) {
    return candidates;
  }
  candidates.sort(
    (a, b) =>
      a.start - b.start ||
      b.end - b.start - (a.end - a.start) ||
      (a.category === b.category ? 0 : a.category === "secret" ? -1 : 1) ||
      a.ruleId.localeCompare(b.ruleId),
  );
  const merged: CandidateSpan[] = [];
  for (const span of candidates) {
    const prev = merged[merged.length - 1];
    if (!prev || span.start >= prev.end) {
      merged.push({ ...span });
    } else if (prev.category !== "secret" && span.category === "secret") {
      merged[merged.length - 1] = { ...span, start: prev.start, end: Math.max(prev.end, span.end) };
    } else {
      prev.end = Math.max(prev.end, span.end);
    }
  }
  return merged;
}

function lineNumberAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
    }
  }
  return line;
}

export function redactText(text: string, options: RedactOptions = {}): RedactionReport {
  const policy = options.policy ?? defaultPolicy();
  const catalog = options.catalog ?? loadDefaultCatalog();
  const disabled = new Set(policy.secrets.disabledRuleIds);
  const protectedRanges = placeholderRanges(text, policy.placeholderTemplate);
  const candidates: CandidateSpan[] = [];
  if (policy.secrets.enabled) {
    candidates.push(
      ...collectSecretCandidates({
        text,
        catalog,
        disabled,
        minEntropy: policy.secrets.minEntropy,
        protectedRanges,
        sourceOverride: options.source,
      }),
    );
  }
  if (policy.pii.enabled) {
    candidates.push(
      ...collectPiiCandidates(
        text,
        policy.pii,
        disabled,
        protectedRanges,
        options.source ?? "builtin",
      ),
    );
  }
  const merged = mergeSpans(candidates);
  if (merged.length === 0) {
    return { redactedText: text, findings: [], advisories: [] };
  }
  const findings: RedactionFinding[] = [];
  let cursor = 0;
  let output = "";
  for (const span of merged) {
    output +=
      text.slice(cursor, span.start) +
      policy.placeholderTemplate.replaceAll("{ruleId}", span.ruleId);
    cursor = span.end;
    const line = lineNumberAt(text, span.start);
    findings.push({
      ruleId: span.ruleId,
      category: span.category,
      start: span.start,
      end: span.end,
      line,
      fingerprint: fingerprintSpan(span.ruleId, line, span.start, span.end),
      source: span.source,
    });
  }
  return { redactedText: output + text.slice(cursor), findings, advisories: [] };
}

export const scanText = (text: string, options: RedactOptions = {}): readonly RedactionFinding[] =>
  redactText(text, options).findings;
