import type { ServerTransport } from "../descriptor.ts";

/** The part of an `mcpServers` entry that every client reads. Headers are left to the clients that take them. */
export function toServerEntry(transport: ServerTransport): Record<string, unknown> {
  if (transport.kind === "http") {
    return { url: transport.url };
  }
  const { command, args, env } = transport;
  return {
    command,
    args: [...args],
    ...(env !== undefined && Object.keys(env).length > 0 ? { env: { ...env } } : {}),
  };
}
