import { randomUUID } from "node:crypto";

import { wrongRequest } from "../node/command-error.ts";
import { clearPersistentProfiles } from "../node/headed-browser.ts";

interface Given {
  readonly site?: string;
  readonly all: boolean;
}

function hostNamed(site: string): string {
  const address = site.includes("://") ? site : `https://${site.replace(/^\*?\./, "")}`;
  const host = URL.canParse(address) ? new URL(address).hostname.replace(/\.$/, "") : "";
  const isWhole = host.includes(".") || host === "localhost" || host.startsWith("[");
  if (!isWhole || host.split(".").some((label) => label === "" || label.includes("*"))) {
    throw wrongRequest(`"${site}" is not the name of a site, such as example.com.`);
  }
  return host;
}

export async function run({ site, all }: Given) {
  if (all === (site !== undefined)) {
    throw wrongRequest("Say which site to clear, or all of them.");
  }
  const host = site === undefined ? undefined : hostNamed(site);
  await clearPersistentProfiles(host);
  const what =
    host === undefined
      ? "Nothing is kept for any site."
      : `No cookies and no site storage are kept for ${host} or a name below it. History and saved passwords stay until all is cleared.`;
  return {
    format: "tool-event",
    version: 1,
    id: randomUUID(),
    name: "browsing-data.cleared",
    at: Date.now(),
    from: "clear-browsing-data",
    text: `${what} To end the sessions as well, sign out on the site.`,
  };
}
