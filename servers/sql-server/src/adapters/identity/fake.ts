import { principalKey } from "../../kernel/config/merge.ts";
import type { AuthConfig } from "../../kernel/config/types.ts";

export interface FakeIdentityOptions {
  readonly hang?: boolean;
  readonly fail?: unknown;
}

export type FakeAuthentication = unknown | ((environment: string, auth: AuthConfig) => unknown);

export interface FakeIdentity {
  readonly calls: AuthConfig[];
  authFor(environment: string, auth: AuthConfig): Promise<unknown>;
  principalKey(auth?: AuthConfig): string;
}

export function createFakeIdentity(
  authentication: FakeAuthentication = {
    type: "default",
    options: { userName: "fake", password: "fake" },
  },
  { hang = false, fail }: FakeIdentityOptions = {},
): FakeIdentity {
  const calls: AuthConfig[] = [];
  return {
    calls,
    async authFor(environment: string, auth: AuthConfig): Promise<unknown> {
      calls.push(auth);
      if (hang) {
        return new Promise(() => {});
      }
      if (fail) {
        throw fail;
      }
      return typeof authentication === "function"
        ? (authentication as (environment: string, auth: AuthConfig) => unknown)(environment, auth)
        : authentication;
    },
    principalKey,
  };
}
