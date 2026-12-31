import {
  cteDefinitions,
  holdsRemoteSource,
  isRemoteName,
  layout,
} from "./cross-database-layout.ts";
import { RESERVED_KEYWORDS } from "./cross-database-targets.ts";
import type { SqlToken } from "./sql-lexer.ts";
import {
  groupEnd,
  isName,
  isPunct,
  isWord,
  namePart,
  readNameAt,
  skipExpression,
  skipTableHint,
} from "./tokens.ts";

interface RemoteScope {
  readonly aliases: Set<string>;
  readonly exposed: Set<string>;
  opaque: boolean;
}

export interface RemoteStandIns {
  readonly ctes: ReadonlySet<string>;
  readonly scopes: ReadonlyMap<number, RemoteScope>;
  readonly scope: readonly number[];
}

const DOUBTFUL_ALIASES = [
  "THROW",
  "SEND",
  "RECEIVE",
  "GET",
  "MOVE",
  "ENABLE",
  "DISABLE",
  "OUTPUT",
  "WINDOW",
];

function skipSystemTime(tokens: readonly SqlToken[], j: number): number | undefined {
  const expression = (k: number): number | undefined => {
    const end = skipExpression(tokens, k);
    return "bad" in end ? undefined : end.next;
  };
  if (isWord(tokens[j], "ALL")) {
    return j + 1;
  }
  if (isWord(tokens[j], "AS") && isWord(tokens[j + 1], "OF")) {
    return expression(j + 2);
  }
  if (isWord(tokens[j], "BETWEEN")) {
    return expression(j + 1);
  }
  if (
    isWord(tokens[j], "CONTAINED") &&
    isWord(tokens[j + 1], "IN") &&
    isPunct(tokens[j + 2], "(")
  ) {
    return groupEnd(tokens, j + 2);
  }
  if (!isWord(tokens[j], "FROM")) {
    return undefined;
  }
  const to = expression(j + 1);
  return to !== undefined && isWord(tokens[to], "TO") ? expression(to + 1) : undefined;
}

function collectRemoteCtes(tokens: readonly SqlToken[], tableAt: readonly boolean[]): Set<string> {
  const definitions = cteDefinitions(tokens);
  const ctes = new Set<string>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const { name, from, next } of definitions) {
      if (ctes.has(name) || !holdsRemoteSource(tokens, tableAt, from, next, ctes)) {
        continue;
      }
      ctes.add(name);
      grew = true;
    }
  }
  return ctes;
}

function matchRemoteSource(
  tokens: readonly SqlToken[],
  tableAt: readonly boolean[],
  i: number,
  ctes: ReadonlySet<string>,
): { readonly parts: readonly string[]; readonly next: number } | undefined {
  if (isPunct(tokens[i], "(")) {
    const next = groupEnd(tokens, i);
    return holdsRemoteSource(tokens, tableAt, i + 1, next, ctes) ? { parts: [], next } : undefined;
  }
  const { parts, next } = readNameAt(tokens, i);
  if (!isRemoteName(parts, ctes)) {
    return undefined;
  }
  return { parts, next: isPunct(tokens[next], "(") ? groupEnd(tokens, next) : next };
}

function recordRemoteStandIn(
  tokens: readonly SqlToken[],
  j: number,
  parts: readonly string[],
  found: RemoteScope,
): void {
  let cursor = j;
  if (isWord(tokens[cursor], "FOR") && isWord(tokens[cursor + 1], "SYSTEM_TIME")) {
    const afterTime = skipSystemTime(tokens, cursor + 2);
    if (afterTime === undefined) {
      found.opaque = true;
      return;
    }
    cursor = afterTime;
  }
  cursor = skipTableHint(tokens, cursor);
  const as = isWord(tokens[cursor], "AS");
  const alias = tokens[as ? cursor + 1 : cursor];
  const aliased =
    alias !== undefined &&
    isName(alias) &&
    (as || alias.kind === "ident" || !RESERVED_KEYWORDS.has(alias.value));
  if (aliased) {
    found.aliases.add(namePart(alias.value));
  }
  const doubtful = aliased && !as && isWord(alias, ...DOUBTFUL_ALIASES);
  if (parts.length >= 3 && (!aliased || doubtful)) {
    const last = parts.at(-1);
    if (last !== undefined) {
      found.exposed.add(last).add(parts.slice(-2).join("."));
    }
  }
}

export function remoteStandIns(tokens: readonly SqlToken[]): RemoteStandIns {
  const { scope, tableAt } = layout(tokens);
  const ctes = collectRemoteCtes(tokens, tableAt);
  const scopes = new Map<number, RemoteScope>();
  const scopeAt = (i: number): RemoteScope => {
    const id = scope[i] ?? -1;
    let entry = scopes.get(id);
    if (entry === undefined) {
      entry = { aliases: new Set(), exposed: new Set(), opaque: false };
      scopes.set(id, entry);
    }
    return entry;
  };
  for (let i = 0; i < tokens.length; i += 1) {
    if (!tableAt[i] || isPunct(tokens[i - 1], ".")) {
      continue;
    }
    const matched = matchRemoteSource(tokens, tableAt, i, ctes);
    if (matched === undefined) {
      continue;
    }
    recordRemoteStandIn(tokens, matched.next, matched.parts, scopeAt(i));
  }
  return { ctes, scopes, scope };
}
