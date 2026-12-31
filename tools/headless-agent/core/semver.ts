export interface ParsedSemver {
  readonly raw: string;
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly prerelease?: string | undefined;
}

export type SemverExtraction =
  | { readonly kind: "ok"; readonly parsed: ParsedSemver }
  | { readonly kind: "missing" }
  | { readonly kind: "ambiguous"; readonly tokens: readonly string[] };

const NUMERIC_ID_RE = /^\d+$/;
const SEMVER_EXACT_RE =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const SEMVER_TOKEN_RE =
  /(?<![0-9A-Za-z._])v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)(?![0-9A-Za-z._+-])/g;

export function parseSemver(token: string): ParsedSemver | undefined {
  const match = SEMVER_EXACT_RE.exec(token.trim());
  if (match === null) {
    return undefined;
  }
  const prerelease = match[4];
  return {
    raw: token.trim().replace(/^v/, ""),
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    ...(prerelease === undefined ? {} : { prerelease }),
  };
}

export function extractUniqueSemver(stdout: string): SemverExtraction {
  const tokens: string[] = [];
  for (const match of stdout.matchAll(SEMVER_TOKEN_RE)) {
    if (match[1] !== undefined) {
      tokens.push(match[1]);
    }
  }
  if (tokens.length === 0) {
    return { kind: "missing" };
  }
  if (tokens.length > 1) {
    return { kind: "ambiguous", tokens };
  }
  const parsed = parseSemver(tokens[0] ?? "");
  return parsed === undefined ? { kind: "missing" } : { kind: "ok", parsed };
}

function compareOrder(a: number, b: number): number {
  return a === b ? 0 : a < b ? -1 : 1;
}

function comparePrereleaseIdentifier(aPart: string, bPart: string): number {
  if (aPart === bPart) {
    return 0;
  }
  const aNum = NUMERIC_ID_RE.test(aPart);
  const bNum = NUMERIC_ID_RE.test(bPart);
  if (aNum && bNum) {
    return compareOrder(Number(aPart), Number(bPart));
  }
  if (aNum !== bNum) {
    return aNum ? -1 : 1;
  }
  return aPart < bPart ? -1 : 1;
}

function comparePrerelease(a: string, b: string): number {
  const aParts = a.split(".");
  const bParts = b.split(".");
  const len = Math.min(aParts.length, bParts.length);
  for (let i = 0; i < len; i += 1) {
    const diff = comparePrereleaseIdentifier(aParts[i] ?? "", bParts[i] ?? "");
    if (diff !== 0) {
      return diff;
    }
  }
  return compareOrder(aParts.length, bParts.length);
}

function compareCoreVersion(a: ParsedSemver, b: ParsedSemver): number {
  return (
    compareOrder(a.major, b.major) ||
    compareOrder(a.minor, b.minor) ||
    compareOrder(a.patch, b.patch)
  );
}

export function compareSemver(actual: string, minimum: string): number {
  const a = parseSemver(actual);
  const b = parseSemver(minimum);
  if (a === undefined || b === undefined) {
    throw new Error(`invalid semver comparison: "${actual}" vs "${minimum}"`);
  }
  const coreDiff = compareCoreVersion(a, b);
  if (coreDiff !== 0) {
    return coreDiff;
  }
  if (a.prerelease === undefined && b.prerelease === undefined) {
    return 0;
  }
  if (a.prerelease === undefined) {
    return 1;
  }
  if (b.prerelease === undefined) {
    return -1;
  }
  return comparePrerelease(a.prerelease, b.prerelease);
}
