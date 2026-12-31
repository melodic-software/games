import { OutcomeError } from "../../kernel/policy/outcomes.ts";
import { compareCodeUnits } from "../../kernel/policy/values.ts";
import type { SessionLease } from "../../kernel/session/session-lease.ts";
import {
  beforeSend,
  LINKED_SERVER_REFUSAL,
  precheckBatch,
  SERVER_TRIGGER_REFUSAL,
  UNREADABLE_TYPES,
  VIEW_DEFINITION_REFUSAL,
} from "./runner-precheck-sql.ts";
import {
  potentialServerTriggerEvents,
  type ServerTriggerEventRow,
  validateServerTriggerEvents,
} from "./server-trigger-events.ts";
import {
  calledProcedures,
  createdProcedures,
  moduleTransactionControl,
  type ScriptBatch,
} from "./statement.ts";

export {
  beforeSend,
  LINKED_SERVER_REFUSAL,
  precheckBatch,
  SERVER_TRIGGER_REFUSAL,
  VIEW_DEFINITION_REFUSAL,
};

interface UnreadableTrigger {
  readonly name: unknown;
  readonly events: readonly string[];
}

interface GroupedServerTrigger {
  readonly name: unknown;
  definition: unknown;
  readonly events: ServerTriggerEventRow[];
}

interface PrecheckRoundState {
  readonly seen: Set<string>;
  readonly found: Set<string>;
  readonly next: Set<string>;
  readonly newDefinitions: string[];
  readonly unreadableServerTriggers: UnreadableTrigger[];
}

const moduleRefusal = (reason: string): OutcomeError =>
  new OutcomeError(`${reason}, so the module check refused the script before it ran`, {
    code: "refused",
    sent: true,
  });

const isReadableDefinition = (definition: unknown): definition is string =>
  typeof definition === "string" && definition.trim() !== "";

const moduleLabel = (kind: unknown, name: unknown): string => {
  const objectKind = kind === "S" ? "server trigger" : kind === "T" ? "trigger" : "procedure";
  return name === null || name === undefined || String(name).trim() === ""
    ? objectKind
    : `${objectKind} ${String(name)}`;
};

function groupServerTriggers(rows: readonly (readonly unknown[])[]): GroupedServerTrigger[] {
  const triggers = new Map<string, GroupedServerTrigger>();
  for (const [kind, name, , definition, typeDesc, eventGroupType] of rows) {
    if (kind !== "S") {
      continue;
    }
    const key = String(name ?? "");
    let entry = triggers.get(key);
    if (entry === undefined) {
      entry = { name, definition, events: [] };
      triggers.set(key, entry);
    } else if (!isReadableDefinition(entry.definition) && isReadableDefinition(definition)) {
      entry.definition = definition;
    }
    entry.events.push({ typeDesc, eventGroupType });
  }
  return [...triggers.values()];
}

function checkUnreadableServerTriggers(
  unreadableTriggers: readonly UnreadableTrigger[],
  texts: readonly string[],
): void {
  if (unreadableTriggers.length === 0) {
    return;
  }
  for (const text of texts) {
    const analysis = potentialServerTriggerEvents(text);
    if (analysis.unreadable) {
      const labels = unreadableTriggers.map((trigger) => moduleLabel("S", trigger.name)).join(", ");
      throw moduleRefusal(
        `${labels} have a definition this login cannot read and an unreadable batch or module could fire them`,
      );
    }
    for (const trigger of unreadableTriggers) {
      const matched = trigger.events.filter((event) => analysis.events.has(event));
      if (matched.length > 0) {
        const label = moduleLabel("S", trigger.name);
        throw moduleRefusal(
          `${label} has a definition this login cannot read and may fire on ${matched.join(", ")}`,
        );
      }
    }
  }
}

function inspectReadableModule(
  kind: unknown,
  name: unknown,
  definition: unknown,
  state: PrecheckRoundState,
): void {
  const control = moduleTransactionControl(definition);
  if (control !== undefined) {
    throw moduleRefusal(
      `${moduleLabel(kind, name)} holds its own transaction control (${control})`,
    );
  }
  const readable = String(definition);
  state.newDefinitions.push(readable);
  for (const called of calledProcedures([{ text: readable }], { strict: false })) {
    if (!state.seen.has(called)) {
      state.next.add(called);
    }
  }
}

function inspectServerTriggers(
  rows: readonly (readonly unknown[])[],
  state: PrecheckRoundState,
): void {
  for (const trigger of groupServerTriggers(rows)) {
    if (isReadableDefinition(trigger.definition)) {
      inspectReadableModule("S", trigger.name, trigger.definition, state);
      continue;
    }
    const verdict = validateServerTriggerEvents(trigger.events);
    if (!verdict.ok) {
      throw moduleRefusal(
        `${moduleLabel("S", trigger.name)} has a definition this login cannot read (${verdict.reason})`,
      );
    }
    state.unreadableServerTriggers.push({ name: trigger.name, events: verdict.events });
  }
}

function inspectDatabaseModules(
  rows: readonly (readonly unknown[])[],
  state: PrecheckRoundState,
): void {
  for (const [kind, name, type, definition] of rows) {
    if (kind === "S") {
      continue;
    }
    if (kind === "C") {
      state.found.add(String(name).toUpperCase());
      if (UNREADABLE_TYPES.includes(String(type).trim())) {
        throw moduleRefusal(
          `${moduleLabel(kind, name)} is a synonym, a CLR or extended procedure, or another module with no SQL definition to read`,
        );
      }
    }
    inspectReadableModule(kind, name, definition, state);
  }
}

function assertNoMissingProcedures(
  names: readonly string[],
  found: ReadonlySet<string>,
  created: ReadonlySet<string>,
): void {
  const missing = names.filter((name) => !found.has(name) && !created.has(name));
  if (missing.length === 0) {
    return;
  }
  const label =
    missing.length === 1 ? `procedure ${missing[0]} is` : `procedures ${missing.join(", ")} are`;
  throw moduleRefusal(
    `${label} not a module in this database (a missing, system, temporary or other-database name) and the script does not create it`,
  );
}

export async function checkModules(
  lease: SessionLease,
  batches: readonly ScriptBatch[],
  { unapproved, timeoutMs }: { readonly unapproved: boolean; readonly timeoutMs: number },
): Promise<void> {
  const created = new Set(createdProcedures(batches));
  let names = calledProcedures(batches);
  const seen = new Set(names);
  const unreadableServerTriggers: UnreadableTrigger[] = [];
  let first = true;
  do {
    const rows: unknown[][] = [];
    await lease.request(precheckBatch(names.length, { unapproved, first }), {
      statement: true,
      params: Object.fromEntries(names.map((name, i) => [`p${i}`, name])),
      onRow: (values) => rows.push(values),
      timeoutMs,
    });
    const roundState: PrecheckRoundState = {
      seen,
      found: new Set(),
      next: new Set(),
      newDefinitions: [],
      unreadableServerTriggers,
    };
    inspectServerTriggers(rows, roundState);
    inspectDatabaseModules(rows, roundState);
    assertNoMissingProcedures(names, roundState.found, created);
    checkUnreadableServerTriggers(
      unreadableServerTriggers,
      first
        ? [...batches.map((batch) => batch.text), ...roundState.newDefinitions]
        : roundState.newDefinitions,
    );
    names = [...roundState.next].sort(compareCodeUnits);
    for (const name of names) {
      seen.add(name);
    }
    first = false;
  } while (names.length > 0);
}
