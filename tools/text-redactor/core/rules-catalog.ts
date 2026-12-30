import type {
  CompiledCatalog,
  CompiledRule,
  RawCatalogDocument,
  RawCatalogRule,
  RuleCatalogPort,
} from "./ports.ts";
import vendoredRules from "./vendor/gitleaks-rules.json" with { type: "json" };

const UNSUPPORTED_GO_SYNTAX = /\(\?-[imsU]+\)|\\[AzZ]/;
const GO_NAMED_GROUP = /\(\?P<([A-Za-z_][A-Za-z0-9_]*)>/g;

export function shannonEntropy(input: string): number {
  if (input.length === 0) {
    return 0;
  }
  const counts = new Map<string, number>();
  let total = 0;
  for (const ch of input) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
    total += 1;
  }
  let bits = 0;
  for (const count of counts.values()) {
    const p = count / total;
    bits -= p * Math.log2(p);
  }
  return bits;
}

function compileRuleRegex(rawPattern: string): RegExp {
  if (UNSUPPORTED_GO_SYNTAX.test(rawPattern)) {
    throw new SyntaxError("unsupported Go-only regex directive");
  }
  const flags = rawPattern.startsWith("(?i)") ? "gid" : "gd";
  const body = (rawPattern.startsWith("(?i)") ? rawPattern.slice(4) : rawPattern).replace(
    GO_NAMED_GROUP,
    "(?<$1>",
  );
  const compiled = new RegExp(body, flags);
  if (compiled.test("")) {
    throw new SyntaxError("pattern matches empty string");
  }
  compiled.lastIndex = 0;
  return compiled;
}

function compileEntry(entry: RawCatalogRule): CompiledRule {
  const keywords = Array.isArray(entry.keywords)
    ? entry.keywords
        .filter((k): k is string => typeof k === "string" && k.length > 0)
        .map((k) => k.toLowerCase())
    : [];
  const rule: CompiledRule = { id: entry.id, regex: compileRuleRegex(entry.regex), keywords };
  const withEntropy =
    typeof entry.entropy === "number" && Number.isFinite(entry.entropy) && entry.entropy > 0
      ? { ...rule, entropy: entry.entropy }
      : rule;
  return entry.secretGroup === undefined
    ? withEntropy
    : { ...withEntropy, secretGroup: entry.secretGroup };
}

export function compileCatalog(document: RawCatalogDocument): CompiledCatalog {
  const rules: CompiledRule[] = [];
  const skipped: Record<string, string> = {};
  for (let i = 0; i < document.rules.length; i += 1) {
    const entry = document.rules[i];
    if (!entry || typeof entry.id !== "string" || typeof entry.regex !== "string") {
      skipped[`#${i}`] = "malformed catalog rule";
      continue;
    }
    try {
      rules.push(compileEntry(entry));
    } catch (error) {
      skipped[entry.id] = error instanceof Error ? error.message : String(error);
    }
  }
  return { sourceVersion: String(document.source_version ?? ""), rules, skipped };
}

let cachedCatalog: CompiledCatalog | undefined;
export function loadDefaultCatalog(): CompiledCatalog {
  cachedCatalog ??= compileCatalog(vendoredRules as RawCatalogDocument);
  return cachedCatalog;
}
export const createVendoredCatalogPort = (): RuleCatalogPort => ({ load: loadDefaultCatalog });
