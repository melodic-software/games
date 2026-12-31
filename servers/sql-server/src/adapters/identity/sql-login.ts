import { principalKey } from "../../kernel/config/merge.ts";
import type { AuthConfig, SecretRef } from "../../kernel/config/types.ts";
import { OutcomeError } from "../../kernel/policy/outcomes.ts";
import { MIN_SUBSTRING_LENGTH } from "../../kernel/policy/redactor.ts";
import type { SessionRole } from "../../kernel/session/pool-types.ts";

const FIELDS = ["user", "password"] as const;
type SqlLoginField = (typeof FIELDS)[number];

interface SecretResolverOptions {
  readonly key: string;
  readonly label: string;
  readonly signal?: AbortSignal | undefined;
  readonly cacheKey: string;
}

interface SecretResolver {
  resolve(ref: SecretRef | undefined, options: SecretResolverOptions): Promise<string>;
  invalidate?(key: string): void;
}

export interface SqlLoginIdentityOptions {
  readonly secrets: SecretResolver;
  readonly register?: (value: unknown) => void;
  readonly warn?: (message: string) => void;
}

interface SqlLoginAuthOptions {
  readonly role?: SessionRole;
  readonly signal?: AbortSignal | undefined;
  readonly server?: string | undefined;
  readonly port?: number | undefined;
}

interface SqlLoginInvalidateOptions {
  readonly role?: SessionRole;
}

interface SqlLoginAuthentication {
  readonly type: "default";
  readonly options: {
    readonly userName: string;
    readonly password: string;
  };
}

export interface SqlLoginIdentity {
  authFor(
    environment: string,
    auth: AuthConfig,
    options?: SqlLoginAuthOptions,
  ): Promise<SqlLoginAuthentication>;
  principalKey(auth?: AuthConfig): string;
  invalidate(
    environment: string,
    auth: AuthConfig | undefined,
    options?: SqlLoginInvalidateOptions,
  ): boolean;
}

const pointer = (environment: string, role: SessionRole, field: SqlLoginField): string =>
  `environments.${environment}.${role === "write" ? "write.auth" : "auth"}.${field}`;

function secretFieldOf(auth: AuthConfig | undefined, field: SqlLoginField): SecretRef | undefined {
  if (auth === undefined || !(field in auth)) {
    return undefined;
  }
  return (auth as Readonly<Record<SqlLoginField, SecretRef | undefined>>)[field];
}

function outcomeOf(error: unknown, environment: string): unknown {
  if (!(error instanceof Error) || error.name !== "SecretCommandError") {
    return error;
  }
  const timedOut = Boolean((error as { readonly timedOut?: unknown }).timedOut);
  return new OutcomeError(`${environment}: ${error.message}`, {
    code: timedOut ? "timeout" : "auth-failed",
    phase: "secret",
    environment,
    timedOut,
  });
}

export function createSqlLoginIdentity({
  secrets,
  register = () => {},
  warn = () => {},
}: SqlLoginIdentityOptions): SqlLoginIdentity {
  const warned = new Set<string>();
  return {
    async authFor(
      environment: string,
      auth: AuthConfig,
      { role = "read", signal, server, port }: SqlLoginAuthOptions = {},
    ): Promise<SqlLoginAuthentication> {
      const resolve = (field: SqlLoginField): Promise<string> => {
        const ref = secretFieldOf(auth, field);
        const at = pointer(environment, role, field);
        const command = ref !== undefined && "command" in ref ? ref.command : null;
        const cacheKey = JSON.stringify([
          server?.toLowerCase() ?? null,
          port ?? null,
          principalKey(auth),
          command ?? null,
          field,
        ]);
        return secrets.resolve(ref, { key: at, label: at, signal, cacheKey });
      };
      try {
        const [userName, password] = await Promise.all([resolve("user"), resolve("password")]);
        register(password);
        const at = pointer(environment, role, "password");
        if (
          typeof password === "string" &&
          password.length < MIN_SUBSTRING_LENGTH &&
          !warned.has(at)
        ) {
          warned.add(at);
          warn(
            `sql-server: the password at ${at} is shorter than ${MIN_SUBSTRING_LENGTH} characters, so output masks it only where it appears on its own (a whole message or a whole JSON string)`,
          );
        }
        return { type: "default", options: { userName, password } };
      } catch (error: unknown) {
        throw outcomeOf(error, environment);
      }
    },
    principalKey,
    invalidate(
      environment: string,
      auth: AuthConfig | undefined,
      { role = "read" }: SqlLoginInvalidateOptions = {},
    ): boolean {
      const commands = FIELDS.filter((field) => {
        const ref = secretFieldOf(auth, field);
        return ref !== undefined && "command" in ref && Array.isArray(ref.command);
      });
      for (const field of commands) {
        secrets.invalidate?.(pointer(environment, role, field));
      }
      return commands.length > 0;
    },
  };
}
