import { principalKey } from "../../kernel/config/merge.ts";
import type { AuthConfig } from "../../kernel/config/types.ts";

type AzureCredentialFactory = (clientId?: string, tenantId?: string) => unknown | Promise<unknown>;

export interface EntraDefaultIdentityOptions {
  readonly createCredential?: AzureCredentialFactory;
}

interface TokenCredentialAuth {
  readonly type: "token-credential";
  readonly options: { readonly credential: unknown };
}

export interface EntraDefaultIdentity {
  authFor(environment: string, auth: AuthConfig): Promise<TokenCredentialAuth>;
  principalKey(auth?: AuthConfig): string;
  invalidate(): false;
}

async function defaultAzureCredential(clientId?: string, tenantId?: string): Promise<unknown> {
  let identity: typeof import("@azure/identity");
  try {
    identity = await import("@azure/identity");
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `cannot load @azure/identity; install @melodic-software/sql-server-mcp with its dependencies: ${message}`,
    );
  }
  const options = {
    ...(clientId === undefined ? {} : { managedIdentityClientId: clientId }),
    ...(tenantId === undefined ? {} : { tenantId }),
  };
  return new identity.DefaultAzureCredential(
    Object.keys(options).length === 0 ? undefined : options,
  );
}

export function createEntraDefaultIdentity({
  createCredential = defaultAzureCredential,
}: EntraDefaultIdentityOptions = {}): EntraDefaultIdentity {
  const credentials = new Map<string, Promise<unknown>>();
  return {
    async authFor(_environment: string, auth: AuthConfig): Promise<TokenCredentialAuth> {
      const key = principalKey(auth);
      const clientId = "clientId" in auth ? auth.clientId : undefined;
      const tenantId = "tenantId" in auth ? auth.tenantId : undefined;
      let credential = credentials.get(key);
      if (credential === undefined) {
        credential = Promise.resolve()
          .then(() => createCredential(clientId, tenantId))
          .catch((error: unknown) => {
            credentials.delete(key);
            throw error;
          });
        credentials.set(key, credential);
      }
      return { type: "token-credential", options: { credential: await credential } };
    },
    principalKey,
    invalidate: (): false => false,
  };
}
