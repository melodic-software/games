import type { EffectiveSettings } from "../config/defaults.ts";
import { samePrincipal } from "../config/merge.ts";
import type { AuthConfig, EnvironmentBinding } from "../config/types.ts";
import type { SessionRole } from "./pool-types.ts";

export const authOf = (
  binding: Pick<EnvironmentBinding, "auth" | "write">,
  role: SessionRole,
): AuthConfig | undefined => (role === "write" ? binding.write?.auth : binding.auth);

export interface ConnectionIdentity {
  readonly server: string;
  readonly port: number | undefined;
  readonly database: string;
  readonly role: AuthConfig | undefined;
  readonly tls: string;
}

type IdentityBinding = Pick<
  EnvironmentBinding,
  "server" | "port" | "databases" | "defaultDatabase" | "auth" | "write"
>;

export function connectionIdentity(
  binding: IdentityBinding,
  role: SessionRole,
  settings: EffectiveSettings,
): ConnectionIdentity {
  const { encrypt, trustServerCertificate, hostNameInCertificate, caFile } = settings.connection;
  return {
    server: binding.server.toLowerCase(),
    port: binding.port,
    database: JSON.stringify([binding.databases, binding.defaultDatabase ?? null]),
    role: authOf(binding, role),
    tls: JSON.stringify([
      encrypt,
      trustServerCertificate,
      hostNameInCertificate ?? null,
      caFile ?? null,
    ]),
  };
}

const IDENTITY_FIELDS = ["server", "port", "database", "role", "tls"] as const;

type ConnectionIdentityField = (typeof IDENTITY_FIELDS)[number];

export interface ConnectionIdentityComparison {
  readonly same: boolean;
  readonly changed: ConnectionIdentityField[];
}

export function compareConnectionIdentity(
  before: IdentityBinding,
  after: IdentityBinding,
  role: SessionRole,
  settingsBefore: EffectiveSettings,
  settingsAfter: EffectiveSettings,
): ConnectionIdentityComparison {
  const a = connectionIdentity(before, role, settingsBefore);
  const b = connectionIdentity(after, role, settingsAfter);
  const changed = IDENTITY_FIELDS.filter((field) =>
    field === "role" ? !(a.role && b.role && samePrincipal(a.role, b.role)) : a[field] !== b[field],
  );
  return { same: changed.length === 0, changed };
}
