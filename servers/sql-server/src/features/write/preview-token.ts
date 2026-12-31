import { createHash, randomBytes } from "node:crypto";

interface PreviewTokenKey {
  readonly environment: string;
  readonly database: string;
  readonly sql: string;
  readonly expectedRows: number;
}

type PreviewTokenVerdict = "ok" | "expired" | "mismatch";

export interface PreviewTokenStore {
  issue(
    key: PreviewTokenKey,
    options: { readonly now: number; readonly lifetimeMs: number },
  ): string;
  take(
    token: string | undefined,
    key: PreviewTokenKey,
    options: { readonly now: number },
  ): PreviewTokenVerdict;
}

interface PreviewTokenEntry {
  readonly environment: string;
  readonly database: string;
  readonly digest: string;
  readonly expectedRows: number;
  readonly expiresAt: number;
}

const digest = (sql: string): string => createHash("sha256").update(sql).digest("hex");

export function createPreviewTokens(): PreviewTokenStore {
  const tokens = new Map<string, PreviewTokenEntry>();
  const sweep = (now: number): void => {
    for (const [token, entry] of tokens) {
      if (entry.expiresAt <= now) {
        tokens.delete(token);
      }
    }
  };
  return {
    issue({ environment, database, sql, expectedRows }, { now, lifetimeMs }) {
      sweep(now);
      const token = randomBytes(24).toString("base64url");
      tokens.set(token, {
        environment,
        database,
        digest: digest(sql),
        expectedRows,
        expiresAt: now + lifetimeMs,
      });
      return token;
    },
    take(token, { environment, database, sql, expectedRows }, { now }) {
      if (token === undefined) {
        return "mismatch";
      }
      const entry = tokens.get(token);
      tokens.delete(token);
      if (entry === undefined) {
        return "mismatch";
      }
      if (entry.expiresAt <= now) {
        return "expired";
      }
      const same =
        entry.environment === environment &&
        entry.database === database &&
        entry.digest === digest(sql) &&
        entry.expectedRows === expectedRows;
      return same ? "ok" : "mismatch";
    },
  };
}
