import { randomUUID } from "node:crypto";
import { existsSync, rmSync } from "node:fs";

import { wrongRequest } from "../node/command-error.ts";
import { asideFrom, openSignInFile, signInFilePath } from "../node/sign-ins/sign-in-file.ts";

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

/** It never says what is kept, since an agent may read the answer. */
export function run({ site, all }: Given) {
  if (all === (site !== undefined)) {
    throw wrongRequest("Say which site to forget, or all of them.");
  }
  const host = site === undefined ? undefined : hostNamed(site);
  const path = signInFilePath();
  if (host === undefined) {
    rmSync(asideFrom(path), { force: true });
  }
  if (existsSync(path)) {
    const file = openSignInFile(path, (problem) => process.emitWarning(problem));
    file.forget(host);
    file.close();
  }
  return {
    format: "tool-event",
    version: 1,
    id: randomUUID(),
    name: "sign-ins.forgotten",
    at: Date.now(),
    from: "forget-sign-ins",
    text: `No sign-in of ${host ?? "any site"} is kept on this computer. To end the sessions as well, sign out on the site.`,
  };
}
