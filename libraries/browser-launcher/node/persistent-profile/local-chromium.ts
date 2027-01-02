import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { PersistentProfile } from "../browser-adapter.ts";
import { drawInSoftware, name } from "../browsers/local-chromium.ts";
import { missingHere } from "../command-error.ts";
import { installedChromium } from "../newest-chromium.ts";
import { keepSessionCookiesFromStart } from "./session-cookies.ts";

const reachScript = fileURLToPath(import.meta.resolve("./reach-browser.ts"));

function stateFolder(): string {
  const given = process.env["XDG_STATE_HOME"] ?? "";
  return isAbsolute(given) ? given : join(homedir(), ".local", "state");
}

export function persistentProfile(
  parent = join(stateFolder(), "toolbox", "browser-user-data"),
): PersistentProfile {
  const folder = join(parent, name);
  return {
    folder,
    reachBrowser(words) {
      if (process.platform === "win32") {
        throw missingHere(
          "Chromium keeps no sign-ins on Windows. Choose windows-chrome in headedBrowsers, or set persistentProfile to false.",
        );
      }
      keepSessionCookiesFromStart(folder);
      const all = ["--password-store=basic", drawInSoftware, ...words];
      return {
        program: process.execPath,
        given: [reachScript, installedChromium({ headed: true }), folder, ...all],
      };
    },
  };
}
