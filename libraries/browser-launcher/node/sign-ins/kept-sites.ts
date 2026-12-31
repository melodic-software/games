import { networkInterfaces } from "node:os";

/** The site that a page belongs to: its origin, or nothing for a page that is no site. */
export function siteAt(address: string): string | undefined {
  const { origin, protocol } = new URL(address);
  return /^https?:$/.test(protocol) && !isThisComputer(hostOf(origin)) ? origin : undefined;
}

export const hostOf = (origin: string): string => new URL(origin).hostname;

/**
 * Projects take turns at the ports of this computer, and its cookies count for every port. What
 * the page of one project stored would show up in the next, so nothing of it is kept.
 */
export function isThisComputer(host: string): boolean {
  const name = host.replace(/^\.|^\[|\]$/g, "").toLowerCase();
  const own = Object.values(networkInterfaces()).flatMap((all) => all ?? []);
  return (
    /^(?:.+\.)?localhost$|^127\.|^0\.0\.0\.0$|^::1?$/.test(name) ||
    own.some(({ address }) => address === name)
  );
}

/** A cookie of a site also counts for the names below it, so both directions belong together. */
export function belongsTo(host: string, site: string): boolean {
  const [one, other] = [host, site].map((name) => `.${name.replace(/^\./, "").toLowerCase()}`);
  return one !== undefined && other !== undefined && (one.endsWith(other) || other.endsWith(one));
}
