import { type SqlToken, tokenizeOrRefuse } from "../../kernel/policy/statement.ts";
import { isName, isWord, namePart } from "../../kernel/policy/tokens.ts";
import { compareCodeUnits } from "../../kernel/policy/values.ts";

export const SERVER_TRIGGER_EVENTS: readonly string[] = Object.freeze([
  "CREATE_DATABASE",
  "ALTER_DATABASE",
  "DROP_DATABASE",
  "CREATE_LOGIN",
  "ALTER_LOGIN",
  "DROP_LOGIN",
  "CREATE_SERVER_ROLE",
  "ALTER_SERVER_ROLE",
  "DROP_SERVER_ROLE",
  "ADD_SERVER_ROLE_MEMBER",
  "DROP_SERVER_ROLE_MEMBER",
  "CREATE_CREDENTIAL",
  "CREATE_SERVER_AUDIT",
  "ALTER_SERVER_AUDIT",
  "DROP_SERVER_AUDIT",
  "CREATE_SERVER_AUDIT_SPECIFICATION",
  "ALTER_SERVER_AUDIT_SPECIFICATION",
  "DROP_SERVER_AUDIT_SPECIFICATION",
  "CREATE_DATABASE_AUDIT_SPECIFICATION",
  "ALTER_DATABASE_AUDIT_SPECIFICATION",
  "DROP_DATABASE_AUDIT_SPECIFICATION",
  "CREATE_EVENT_SESSION",
  "ALTER_EVENT_SESSION",
  "DROP_EVENT_SESSION",
  "GRANT_SERVER",
  "REVOKE_SERVER",
  "DENY_SERVER",
  "GRANT_DATABASE",
  "REVOKE_DATABASE",
  "ADD_ROLE_MEMBER",
]);

const SERVER_TRIGGER_EVENT_SET = new Set(SERVER_TRIGGER_EVENTS);

const PERMISSION_TRIGGER_EVENTS = new Map<string, readonly string[]>([
  ["GRANT", ["GRANT_SERVER", "GRANT_DATABASE"]],
  ["REVOKE", ["REVOKE_SERVER", "REVOKE_DATABASE"]],
  ["DENY", ["DENY_SERVER", "GRANT_DATABASE"]],
]);

const PROC_TRIGGER_EVENTS = new Map<string, readonly string[]>([
  ["SP_ADDROLEMEMBER", ["ADD_ROLE_MEMBER"]],
  ["SP_ADDSRVROLEMEMBER", ["ADD_SERVER_ROLE_MEMBER"]],
  ["SP_DROPSRVROLEMEMBER", ["DROP_SERVER_ROLE_MEMBER"]],
  ["SP_ADDLOGIN", ["CREATE_LOGIN"]],
  ["SP_GRANTLOGIN", ["CREATE_LOGIN"]],
  ["XP_GRANTLOGIN", ["CREATE_LOGIN"]],
  ["SP_DENYLOGIN", ["CREATE_LOGIN"]],
  ["SP_DEFAULTDB", ["ALTER_LOGIN"]],
  ["SP_DEFAULTLANGUAGE", ["ALTER_LOGIN"]],
  ["SP_PASSWORD", ["ALTER_LOGIN"]],
  ["SP_CHANGE_USERS_LOGIN", ["ALTER_LOGIN"]],
  ["SP_DROPLOGIN", ["DROP_LOGIN"]],
  ["SP_REVOKELOGIN", ["DROP_LOGIN"]],
  ["SP_RENAMEDB", ["ALTER_DATABASE"]],
]);

const DDL_OBJECTS: readonly { readonly words: readonly string[]; readonly suffix: string }[] = [
  { words: ["DATABASE", "AUDIT", "SPECIFICATION"], suffix: "DATABASE_AUDIT_SPECIFICATION" },
  { words: ["DATABASE", "SCOPED", "CREDENTIAL"], suffix: "CREDENTIAL" },
  { words: ["DATABASE"], suffix: "DATABASE" },
  { words: ["LOGIN"], suffix: "LOGIN" },
  { words: ["CREDENTIAL"], suffix: "CREDENTIAL" },
  { words: ["SERVER", "ROLE"], suffix: "SERVER_ROLE" },
  { words: ["SERVER", "AUDIT", "SPECIFICATION"], suffix: "SERVER_AUDIT_SPECIFICATION" },
  { words: ["SERVER", "AUDIT"], suffix: "SERVER_AUDIT" },
  { words: ["EVENT", "SESSION"], suffix: "EVENT_SESSION" },
];

export interface ServerTriggerEventRow {
  readonly typeDesc?: unknown;
  readonly eventGroupType?: unknown;
}

export type ServerTriggerEventValidation =
  | { readonly ok: true; readonly events: string[] }
  | { readonly ok: false; readonly reason: string };

export type PotentialTriggerEventsResult =
  { readonly unreadable: true } | { readonly unreadable: false; readonly events: Set<string> };

function readDdlVerbs(
  tokens: readonly SqlToken[],
  i: number,
): { readonly verbs: readonly string[]; readonly next: number } | undefined {
  if (isWord(tokens[i], "CREATE")) {
    if (isWord(tokens[i + 1], "OR") && isWord(tokens[i + 2], "ALTER")) {
      return { verbs: ["CREATE", "ALTER"], next: i + 3 };
    }
    return { verbs: ["CREATE"], next: i + 1 };
  }
  if (isWord(tokens[i], "ALTER")) {
    return { verbs: ["ALTER"], next: i + 1 };
  }
  if (isWord(tokens[i], "DROP")) {
    return { verbs: ["DROP"], next: i + 1 };
  }
  return undefined;
}

function addVerbEvents(events: Set<string>, verbs: readonly string[], suffix: string): void {
  for (const verb of verbs) {
    const event = `${verb}_${suffix}`;
    if (SERVER_TRIGGER_EVENT_SET.has(event)) {
      events.add(event);
    }
  }
}

function matchAlterRoleDdl(events: Set<string>, tokens: readonly SqlToken[], j: number): void {
  const t1 = tokens[j + 1];
  const t2 = tokens[j + 2];
  const nonAddRoleChange =
    isName(t1) &&
    ((isWord(t2, "DROP") && isWord(tokens[j + 3], "MEMBER")) ||
      (isWord(t2, "WITH") && isWord(tokens[j + 3], "NAME")));
  if (!nonAddRoleChange) {
    events.add("ADD_ROLE_MEMBER");
  }
}

function matchDdlAt(events: Set<string>, tokens: readonly SqlToken[], i: number): void {
  const ddl = readDdlVerbs(tokens, i);
  if (ddl === undefined) {
    return;
  }
  const { verbs, next: j } = ddl;
  const object = DDL_OBJECTS.find(({ words }) =>
    words.every((word, offset) => isWord(tokens[j + offset], word)),
  );
  if (object !== undefined) {
    addVerbEvents(events, verbs, object.suffix);
  }
  if (!verbs.includes("ALTER")) {
    return;
  }
  if (object?.suffix === "SERVER_ROLE") {
    events.add("ADD_SERVER_ROLE_MEMBER");
    events.add("DROP_SERVER_ROLE_MEMBER");
  }
  if (isWord(tokens[j], "ROLE")) {
    matchAlterRoleDdl(events, tokens, j);
  }
}

export function validateServerTriggerEvents(events: unknown): ServerTriggerEventValidation {
  if (!Array.isArray(events) || events.length === 0) {
    return { ok: false, reason: "no event rows" };
  }
  const modeled = new Set<string>();
  for (const entry of events) {
    if (entry === null || typeof entry !== "object") {
      return { ok: false, reason: "invalid event row" };
    }
    const { typeDesc, eventGroupType } = entry as ServerTriggerEventRow;
    if (eventGroupType !== null && eventGroupType !== undefined) {
      return { ok: false, reason: `event group ${String(eventGroupType)}` };
    }
    if (typeof typeDesc !== "string" || typeDesc.trim() === "") {
      return { ok: false, reason: "missing event type" };
    }
    const name = typeDesc.trim().toUpperCase();
    if (!SERVER_TRIGGER_EVENT_SET.has(name)) {
      return { ok: false, reason: `unmodeled event ${name}` };
    }
    modeled.add(name);
  }
  return { ok: true, events: [...modeled].sort(compareCodeUnits) };
}

function addEventList(events: Set<string>, list: readonly string[] | undefined): void {
  if (list === undefined) {
    return;
  }
  for (const event of list) {
    events.add(event);
  }
}

function collectTokenTriggerEvents(
  events: Set<string>,
  tokens: readonly SqlToken[],
  i: number,
): void {
  const t = tokens[i];
  if (t === undefined) {
    return;
  }
  if (t.kind === "word") {
    addEventList(events, PERMISSION_TRIGGER_EVENTS.get(t.value));
  }
  if (isName(t)) {
    addEventList(events, PROC_TRIGGER_EVENTS.get(namePart(t.value)));
  }
  matchDdlAt(events, tokens, i);
}

export function potentialServerTriggerEvents(text: unknown): PotentialTriggerEventsResult {
  if (typeof text !== "string") {
    return { unreadable: true };
  }
  const tokenized = tokenizeOrRefuse(text);
  if ("refusal" in tokenized) {
    return { unreadable: true };
  }
  const events = new Set<string>();
  for (let i = 0; i < tokenized.tokens.length; i += 1) {
    collectTokenTriggerEvents(events, tokenized.tokens, i);
  }
  return { unreadable: false, events };
}
