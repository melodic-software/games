import { OutcomeError } from "../../kernel/policy/outcomes.ts";

export const UNREADABLE_TYPES: readonly string[] = ["PC", "X", "SN", "RF", "FS"];

export const LINKED_SERVER_REFUSAL = Object.freeze({
  number: 51011,
  text: "the server has a linked server, and a script that runs without approval may not run where one could be reached",
});

export const VIEW_DEFINITION_REFUSAL = Object.freeze({
  number: 51012,
  text: "the write login lacks VIEW DEFINITION on the database, so the module check cannot read every trigger and procedure",
});

export const SERVER_TRIGGER_REFUSAL = Object.freeze({
  number: 51013,
  text: "the write login lacks VIEW ANY DEFINITION on the server, so the module check cannot read every server-level trigger",
});

const SERVER_TRIGGERS =
  "IF SERVERPROPERTY('EngineEdition') <> 5 EXEC sys.sp_executesql N'SELECT N''S'', t.name, t.type, m.definition, e.type_desc, e.event_group_type " +
  "FROM sys.server_triggers AS t LEFT JOIN sys.server_sql_modules AS m ON m.object_id = t.object_id LEFT JOIN sys.server_trigger_events AS e ON e.object_id = t.object_id';";

const throwing = ({ number, text }: { readonly number: number; readonly text: string }): string =>
  `THROW ${number}, N'${text}', 1;`;

export function precheckBatch(
  procedures: number,
  {
    unapproved = false,
    first = true,
  }: { readonly unapproved?: boolean; readonly first?: boolean } = {},
): string {
  const names = Array.from({ length: procedures }, (_, i) => `@p${i}`);
  const called =
    "SELECT N'C', o.name, o.type, m.definition FROM sys.objects AS o LEFT JOIN sys.sql_modules AS m ON m.object_id = o.object_id " +
    `WHERE o.type IN ('P', 'FN', ${UNREADABLE_TYPES.map((type) => `'${type}'`).join(", ")}) AND UPPER(o.name) IN (${names.join(", ")})`;
  const lines: string[] = [];
  if (first) {
    if (unapproved) {
      lines.push(
        `IF EXISTS (SELECT 1 FROM sys.servers WHERE server_id <> 0) ${throwing(LINKED_SERVER_REFUSAL)}`,
      );
    }
    lines.push(
      `IF HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'VIEW DEFINITION') <> 1 ${throwing(VIEW_DEFINITION_REFUSAL)}`,
      `IF SERVERPROPERTY('EngineEdition') <> 5 AND HAS_PERMS_BY_NAME(NULL, NULL, 'VIEW ANY DEFINITION') <> 1 ${throwing(SERVER_TRIGGER_REFUSAL)}`,
      SERVER_TRIGGERS,
      "SELECT N'T', t.name, t.type, m.definition FROM sys.triggers AS t LEFT JOIN sys.sql_modules AS m ON m.object_id = t.object_id",
    );
  }
  if (names.length > 0) {
    lines.push(first ? `UNION ALL ${called}` : called);
  }
  lines.push(";");
  return lines.join("\n");
}

interface DriverErrorLike {
  readonly number?: unknown;
  readonly message?: unknown;
}

export function beforeSend(error: unknown): OutcomeError {
  const shape: DriverErrorLike =
    typeof error === "object" && error !== null ? (error as DriverErrorLike) : {};
  if (
    shape.number === LINKED_SERVER_REFUSAL.number &&
    shape.message === LINKED_SERVER_REFUSAL.text
  ) {
    return new OutcomeError(
      "the server has a linked server, so a script that runs without approval is refused; nothing was sent",
      { code: "refused", sent: true },
    );
  }
  for (const guard of [VIEW_DEFINITION_REFUSAL, SERVER_TRIGGER_REFUSAL]) {
    if (shape.number === guard.number && shape.message === guard.text) {
      return new OutcomeError(`${guard.text}; the script was refused and nothing was sent`, {
        code: "refused",
        sent: true,
      });
    }
  }
  if (error instanceof OutcomeError) {
    return error;
  }
  return new OutcomeError(`no script batch was sent: ${String(shape.message)}`, {
    code: "failed-before-send",
    cause: error,
  });
}
