import { randomUUID } from "node:crypto";

import { wrongRequest } from "../node/command-error.ts";
import { forgetSignIns } from "../node/window-for-person.ts";

interface Given {
  readonly site?: string;
  readonly all: boolean;
}

function hostNamed(site: string): string {
  const address = site.includes("://") ? site : `https://${site}`;
  if (!URL.canParse(address)) {
    throw wrongRequest(`"${site}" is not the name of a site, such as example.com.`);
  }
  return new URL(address).hostname;
}

/** It never says what was kept, since an agent may read the answer. */
export async function run({ site, all }: Given) {
  if (all === (site !== undefined)) {
    throw wrongRequest("Say which site to forget, or all of them.");
  }
  const host = site === undefined ? undefined : hostNamed(site);
  await forgetSignIns(host);
  const what = host === undefined ? "for any site" : `for ${host} or a name below it`;
  return {
    format: "tool-event",
    version: 1,
    id: randomUUID(),
    name: "sign-ins.forgotten",
    at: Date.now(),
    from: "forget-sign-ins",
    text: `Nothing is kept ${what}. To end the sessions as well, sign out on the site.`,
  };
}
