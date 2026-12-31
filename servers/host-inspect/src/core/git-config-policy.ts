import {
  ALLOWED_BOOL_ALT,
  ALLOWED_BRANCH_KEYS,
  ALLOWED_CORE_KEYS,
  ALLOWED_EXTENSIONS_KEYS,
  ALLOWED_OBJECTFORMAT_ALT,
  ALLOWED_REFSTORAGE_ALT,
  ALLOWED_REMOTE_KEYS,
  DANGEROUS_KEYS_ALT,
  DANGEROUS_SECTIONS_ALT,
  MAX_CONFIG_BYTES,
} from "./git-policy-constants.ts";

const ALLOWED_REFSTORAGE_PATTERN = new RegExp(`^(?:${ALLOWED_REFSTORAGE_ALT})$`, "i");
const ALLOWED_OBJECTFORMAT_PATTERN = new RegExp(`^(?:${ALLOWED_OBJECTFORMAT_ALT})$`, "i");
const ALLOWED_BOOL_PATTERN = new RegExp(`^(?:${ALLOWED_BOOL_ALT})$`, "i");
const DANGEROUS_SECTION_PATTERN = new RegExp(
  `^\\[\\s*(?:${DANGEROUS_SECTIONS_ALT})(?:[\\s"\\].]|$)`,
  "i",
);
const DANGEROUS_LFS_SECTION_PATTERN = /^\[\s*lfs(?:\s*\.\s*|\s+")extension(?:[."\]]|\s|$)/i;
const DANGEROUS_KEY_PATTERN = new RegExp(`^(?:[a-z0-9.-]*\\.)?(?:${DANGEROUS_KEYS_ALT})$`, "i");
const DANGEROUS_LFS_KEY_PATTERN = /(?:^|\.)lfs\.extension(?:\.|$)/i;

type AllowedSection = "core" | "extensions" | "remote" | "branch" | "other";

const ALLOWED_KEYS_BY_SECTION: Readonly<
  Record<Exclude<AllowedSection, "other">, ReadonlySet<string>>
> = {
  core: new Set(ALLOWED_CORE_KEYS),
  extensions: new Set(ALLOWED_EXTENSIONS_KEYS),
  remote: new Set(ALLOWED_REMOTE_KEYS),
  branch: new Set(ALLOWED_BRANCH_KEYS),
};

const UTF8_ENCODER = new TextEncoder();

function stripCommentAndCheckContinuation(
  phys: string,
): { readonly ok: true; readonly text: string } | { readonly ok: false } {
  let inQuote = false;
  let out = "";
  for (let i = 0; i < phys.length; i += 1) {
    const ch = phys[i];
    if (ch === "\\") {
      if (i + 1 < phys.length) {
        out += `\\${phys[i + 1]}`;
        i += 1;
        continue;
      }
      return { ok: false };
    }
    if (!inQuote && (ch === "#" || ch === ";")) {
      return { ok: true, text: out };
    }
    if (ch === '"') {
      inQuote = !inQuote;
    }
    out += ch;
  }
  return { ok: true, text: out };
}

function splitConfigSegments(line: string): string[] {
  const parts: string[] = [];
  let inQuote = false;
  let inSection = false;
  let start = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "\\" && i + 1 < line.length) {
      i += 1;
      continue;
    }
    if (ch === '"') {
      inQuote = !inQuote;
      continue;
    }
    if (!inQuote && ch === "[" && line.slice(start, i).trim() === "") {
      inSection = true;
    } else if (inSection && !inQuote && ch === "]") {
      parts.push(line.slice(start, i + 1).trim());
      start = i + 1;
      inSection = false;
    }
  }
  const tail = line.slice(start).trim();
  if (tail !== "") {
    parts.push(tail);
  }
  return parts;
}

function classifySafeSection(header: string): AllowedSection | undefined {
  if (DANGEROUS_SECTION_PATTERN.test(header) || DANGEROUS_LFS_SECTION_PATTERN.test(header)) {
    return undefined;
  }
  if (/^\[\s*core\s*\]$/i.test(header)) {
    return "core";
  }
  if (/^\[\s*extensions\s*\]$/i.test(header)) {
    return "extensions";
  }
  if (/^\[\s*remote\s+"(?:[^"\\]|\\.)+"\s*\]$/i.test(header)) {
    return "remote";
  }
  if (/^\[\s*branch\s+"(?:[^"\\]|\\.)+"\s*\]$/i.test(header)) {
    return "branch";
  }
  return "other";
}

function isValidExtensionDirective(lowerKey: string, eqIndex: number, trimmed: string): boolean {
  if (lowerKey === "worktreeconfig") {
    return eqIndex < 0 || ALLOWED_BOOL_PATTERN.test(trimmed.slice(eqIndex + 1).trim());
  }
  if (lowerKey !== "refstorage" && lowerKey !== "objectformat") {
    return true;
  }
  if (eqIndex < 0) {
    return false;
  }
  const val = trimmed.slice(eqIndex + 1).trim();
  return lowerKey === "refstorage"
    ? ALLOWED_REFSTORAGE_PATTERN.test(val)
    : ALLOWED_OBJECTFORMAT_PATTERN.test(val);
}

function validateAndSanitizePart(
  trimmed: string,
  state: { section: AllowedSection; readonly out: string[] },
): boolean {
  if (trimmed === "") {
    return true;
  }
  if (trimmed.startsWith("[")) {
    const next = classifySafeSection(trimmed);
    if (next === undefined) {
      return false;
    }
    state.section = next;
    if (next !== "other") {
      state.out.push(trimmed);
    }
    return true;
  }
  const eqIndex = trimmed.indexOf("=");
  const key = (eqIndex >= 0 ? trimmed.slice(0, eqIndex) : trimmed).trim();
  if (DANGEROUS_KEY_PATTERN.test(key) || DANGEROUS_LFS_KEY_PATTERN.test(key)) {
    return false;
  }
  const lowerKey = key.toLowerCase();
  if (state.section === "extensions" && !isValidExtensionDirective(lowerKey, eqIndex, trimmed)) {
    return false;
  }
  if (state.section !== "other" && ALLOWED_KEYS_BY_SECTION[state.section].has(lowerKey)) {
    state.out.push(`\t${trimmed}`);
  }
  return true;
}

export function sanitizeCrossUserGitConfig(raw: string): string | undefined {
  if (raw.includes("\0") || UTF8_ENCODER.encode(raw).byteLength > MAX_CONFIG_BYTES) {
    return undefined;
  }
  const state: { section: AllowedSection; readonly out: string[] } = { section: "other", out: [] };
  for (const phys of raw.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const stripped = stripCommentAndCheckContinuation(phys);
    if (!stripped.ok) {
      return undefined;
    }
    for (const part of splitConfigSegments(stripped.text)) {
      if (!validateAndSanitizePart(part, state)) {
        return undefined;
      }
    }
  }
  return `${state.out.join("\n")}\n`;
}

export function hasDangerousGitConfigContent(raw: string): boolean {
  return sanitizeCrossUserGitConfig(raw) === undefined;
}
