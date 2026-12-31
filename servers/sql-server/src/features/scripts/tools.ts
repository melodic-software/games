import { ToolInputError } from "../../kernel/policy/refusals.ts";
import {
  databaseProperty,
  environmentProperty,
  nonEmptyString,
  REQUIRES_USER_INTERACTION,
  type ToolEntry,
} from "../../kernel/policy/tool-registry.ts";
import {
  PROCESS_CLOCK,
  runScriptCall,
  type ScriptToolContext,
  storeFor,
  TOKEN_REFUSALS,
  tokenBinding,
} from "./tool-helpers.ts";

const DRY_RUN_CAVEATS =
  "A dry run executes the script for real inside a transaction it always rolls back: it takes and holds locks while it runs, fires triggers, " +
  "and consumes identity and sequence values, which stay consumed; it cannot undo anything outside the transaction. ";

const SCRIPT_REFUSALS =
  "Refused unless this registration was started with --write and the environment sets scripts.mode approve and a write login. " +
  "The script is split on GO lines and refused before anything is sent for: Unicode bidirectional control characters, GO with a count, sqlcmd commands and variables, four-part names, " +
  "remote rowset functions, the external REST procedure, system and extended procedures, calls to a procedure named with a database part, USE, dynamic SQL, WHILE and GOTO, statements that cannot run in a transaction, " +
  "a COMMIT beyond its BEGIN TRAN count, transaction control in a module body, and, after a COMMIT or ROLLBACK, any statement in that batch but RAISERROR, THROW, PRINT, COMMIT and ROLLBACK. " +
  "Any trigger, or a procedure the script reaches at any depth, that holds its own transaction control or dynamic SQL, and a called name that is not " +
  "a SQL module in the database, refuse the script before it runs. ";

export const SCRIPT_TOOLS: readonly ToolEntry[] = [
  {
    definition: {
      name: "script_dry_run",
      title: "Dry-run a deployment script",
      description:
        "Runs a T-SQL script, batch by batch, on one connection inside a transaction, then rolls it back, and returns a token that script_commit takes once " +
        "for this exact script, environment, database, server, login and config. " +
        DRY_RUN_CAVEATS +
        SCRIPT_REFUSALS +
        "Returns outcome rolled-back, the token, and per batch the log records each database gained and the shape of each result set, never rows. " +
        "An error whose code is unknown means a batch was sent and then the run failed: read the database before running it again.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["scriptText"],
        properties: {
          scriptText: nonEmptyString("The whole script, as text without a byte order mark."),
          environment: environmentProperty,
          database: databaseProperty,
        },
      },
      annotations: { destructiveHint: true },
      _meta: { [REQUIRES_USER_INTERACTION]: true },
    },
    statementClass: "write",
    handler: async (input) => {
      const context = input as unknown as ScriptToolContext<{ readonly scriptText: string }>;
      const {
        writeExecutor,
        binding,
        database,
        args,
        signal,
        startedAt,
        clock = PROCESS_CLOCK,
        unapproved = false,
      } = context;
      return runScriptCall(context, "script_dry_run", {
        run: async ({ batches, settings, pendingId }) => {
          const run = await writeExecutor.runScript(
            { database, batches, limits: settings.limits, clock, unapproved },
            { signal, startedAt },
          );
          const store = storeFor(clock);
          const { token } = store.issue(tokenBinding(binding, database, args.scriptText));
          store.complete(token, {
            ...run.signature,
            ...(pendingId === undefined ? {} : { dryRunId: pendingId }),
          });
          return {
            outcome: "rolled-back",
            token,
            batches: run.signature.batches.map(({ records, resultSets }) => ({
              records,
              resultSets,
            })),
          };
        },
      });
    },
  },
  {
    definition: {
      name: "script_commit",
      title: "Commit a dry-run deployment script",
      description:
        "Runs the script script_dry_run took, with its token, the same way, and commits only when the run's effect signature (per batch, the log records " +
        "each database gained, error-free completion and the shape of each result set) equals the dry run's; otherwise it rolls back with " +
        "rolled-back-signature-mismatch and both signatures. The signature cannot see a change of values that writes the same number of log records. " +
        "The token is good once, consumed when presented, and is refused for another script, environment, database, server, login or config. " +
        "Enforces the same opt-in, static, and module rules as script_dry_run. " +
        "An error whose code is unknown means a batch was sent and whether anything committed is not known: read the database before running it again.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["scriptText", "token"],
        properties: {
          scriptText: nonEmptyString("The script exactly as script_dry_run was given it."),
          token: nonEmptyString("The token script_dry_run returned for this script."),
          environment: environmentProperty,
          database: databaseProperty,
        },
      },
      annotations: { destructiveHint: true },
      _meta: { [REQUIRES_USER_INTERACTION]: true },
    },
    statementClass: "write",
    handler: async (input) => {
      const context = input as unknown as ScriptToolContext<{
        readonly scriptText: string;
        readonly token: string;
      }>;
      const {
        writeExecutor,
        binding,
        database,
        args,
        signal,
        startedAt,
        clock = PROCESS_CLOCK,
        unapproved = false,
      } = context;
      return runScriptCall(context, "script_commit", {
        redeem: async () => {
          const store = storeFor(clock);
          const verdict = store.redeem(
            args.token,
            tokenBinding(binding, database, args.scriptText),
          );
          if (!verdict.ok) {
            const [code, message] = TOKEN_REFUSALS[verdict.kind];
            throw new ToolInputError(message, { code, environment: binding.environment });
          }
          const { dryRunId, ...signature } = verdict.signature;
          return { signature, dryRunId };
        },
        run: async ({ batches, settings, redeemed }) => {
          const run = await writeExecutor.runScript(
            {
              database,
              batches,
              limits: settings.limits,
              clock,
              unapproved,
              dry: redeemed?.signature,
            },
            { signal, startedAt },
          );
          return {
            committed: true,
            outcome: "committed",
            advisory: run.outcome === "committed" ? run.advisory : [],
          };
        },
      });
    },
  },
];
