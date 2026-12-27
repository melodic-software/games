import { mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { type Browser, firefox } from "playwright-core";

import { askPageForGraphicsCard } from "../graphics-card.ts";
import { openRelay, openRun, startOwner, waitForAddress } from "./windows-host/launcher.ts";

export const name = "windows-firefox";
export const needsGraphicsCard = true;
export const findGraphicsCard = askPageForGraphicsCard;

const brand = "Firefox";
const startLimitSeconds = 60;
const preferences = "preferences.txt";
const nameInProfile = "user.js";
const files = ["run-firefox.ps1", "hidden-desktop.cs", "policies.json", preferences];

const readPort = (text: string): string | undefined => /"ws_port":\s*(\d+)/.exec(text)?.[1];

export async function open(cleanUp: AsyncDisposableStack): Promise<Browser> {
  const run = openRun(
    files.map((file) => `firefox/${file}`),
    cleanUp,
  );
  const profile = join(run.folder, "profile");
  mkdirSync(profile);
  renameSync(join(run.folder, preferences), join(profile, nameInProfile));
  const owner = startOwner(
    run,
    { brand, file: "run-firefox.ps1", given: ["-File", "firefox.exe", "-Title", brand] },
    cleanUp,
  );
  const port = await waitForAddress(owner, join(profile, "WebDriverBiDiServer.json"), {
    seconds: startLimitSeconds,
    read: readPort,
  });
  await openRelay(run, { browserPort: port, ownPort: Number(port) }, cleanUp);
  const browser = await firefox.launch({
    channel: "moz-firefox",
    executablePath: fileURLToPath(
      import.meta.resolve("./windows-host/firefox/announce-address.ts"),
    ),
    env: { ...process.env, FIREFOX_PORT: port },
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
  cleanUp.defer(() => browser.close());
  return browser;
}
