import type { KnownComment } from "../core/query.ts";

export type ShownStatus = KnownComment["status"] | "sending";

export function statusShown(status: ShownStatus, { hasAgent }: { readonly hasAgent: boolean }) {
  if (hasAgent) {
    return status;
  }
  return status === "sent" ? "sending" : whenTaken(status);
}
const whenTaken = (status: ShownStatus): ShownStatus => (status === "read" ? "sent" : status);
