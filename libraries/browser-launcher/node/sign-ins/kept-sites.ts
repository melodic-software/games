import { hostname, networkInterfaces } from "node:os";

const ownNames = new Set([
  hostname().toLowerCase(),
  ...Object.values(networkInterfaces()).flatMap((all) => all?.map(({ address }) => address) ?? []),
]);

/** The site that a page belongs to: its origin, or nothing for a page that is no site. */
export function siteAt(address: string): string | undefined {
  if (!URL.canParse(address)) {
    return undefined;
  }
  const { origin, protocol, hostname } = new URL(address);
  return /^https?:$/.test(protocol) && !isThisComputer(hostname) ? origin : undefined;
}

/**
 * Projects take turns at the ports of this computer, and its cookies count for every port. What
 * the page of one project stored would show up in the next, so nothing of it is kept.
 */
export function isThisComputer(host: string): boolean {
  const name = host.replace(/^\.|^\[|\]$|\.$/g, "").toLowerCase();
  return (
    /^(?:.+\.)?localhost$|^127\.|^0\.0\.0\.0$|^::1?$|^::ffff:7f/.test(name) || ownNames.has(name)
  );
}
