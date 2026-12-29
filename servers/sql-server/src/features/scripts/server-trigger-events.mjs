import { tokenizeOrRefuse } from "../../kernel/policy/statement.mjs";
import { isName, isWord, namePart } from "../../kernel/policy/tokens.mjs";
import { compareCodeUnits } from "../../kernel/policy/values.mjs";

export const SERVER_TRIGGER_EVENTS = Object.freeze([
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

const PERMISSION_TRIGGER_EVENTS = new Map([
  ["GRANT", ["GRANT_SERVER", "GRANT_DATABASE"]],
  ["REVOKE", ["REVOKE_SERVER", "REVOKE_DATABASE"]],
  ["DENY", ["DENY_SERVER", "GRANT_DATABASE"]],
]);

const PROC_TRIGGER_EVENTS = new Map([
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

const DDL_OBJECTS = [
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

function readDdlVerbs(tokens, i) {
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

function addVerbEvents(events, verbs, suffix) {
  for (const verb of verbs) {
    const event = `${verb}_${suffix}`;
    if (SERVER_TRIGGER_EVENT_SET.has(event)) {
      events.add(event);
    }
  }
}

function matchAlterRoleDdl(events, tokens, j) {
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

function matchDdlAt(events, tokens, i) {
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

export function validateServerTriggerEvents(events) {
  if (!Array.isArray(events) || events.length === 0) {
    return { ok: false, reason: "no event rows" };
  }
  const modeled = new Set();
  for (const entry of events) {
    if (entry === null || typeof entry !== "object") {
      return { ok: false, reason: "invalid event row" };
    }
    const { typeDesc, eventGroupType } = entry;
    if (eventGroupType !== null && eventGroupType !== undefined) {
      return { ok: false, reason: `event group ${eventGroupType}` };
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

function addEventList(events, list) {
  if (list === undefined) {
    return;
  }
  for (const event of list) {
    events.add(event);
  }
}

function collectTokenTriggerEvents(events, tokens, i) {
  const t = tokens[i];
  if (t.kind === "word") {
    addEventList(events, PERMISSION_TRIGGER_EVENTS.get(t.value));
  }
  if (isName(t)) {
    addEventList(events, PROC_TRIGGER_EVENTS.get(namePart(t.value)));
  }
  matchDdlAt(events, tokens, i);
}

export function potentialServerTriggerEvents(text) {
  if (typeof text !== "string") {
    return { unreadable: true };
  }
  const tokenized = tokenizeOrRefuse(text);
  if ("refusal" in tokenized) {
    return { unreadable: true };
  }
  const events = new Set();
  for (let i = 0; i < tokenized.tokens.length; i += 1) {
    collectTokenTriggerEvents(events, tokenized.tokens, i);
  }
  return { unreadable: false, events };
}
