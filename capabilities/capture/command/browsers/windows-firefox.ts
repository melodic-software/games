import { mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";

import { type Browser, firefox } from "playwright-core";

import { askPageForGraphicsCard } from "../graphics-card.ts";
import { openRelay, openRun, startOwner, waitForAddress } from "./windows/run.ts";

export const name = "windows-firefox";
export const needsGraphicsCard = true;
export const findGraphicsCard = askPageForGraphicsCard;

const title = "Firefox";
const startLimitSeconds = 60;
const settings = "user.js";
const files = ["run-firefox.ps1", "hidden-desktop.cs", "policies.json", settings];

const readPort = (text: string): string | undefined => /"ws_port":\s*(\d+)/.exec(text)?.[1];

export async function open(cleanUp: AsyncDisposableStack): Promise<Browser> {
  const run = openRun(
    files.map((file) => `firefox/${file}`),
    cleanUp,
  );
  const profile = join(run.folder, "profile");
  mkdirSync(profile);
  renameSync(join(run.folder, settings), join(profile, settings));
  const owner = startOwner(
    run,
    { title, file: "run-firefox.ps1", given: ["-File", "firefox.exe", "-Title", title] },
    cleanUp,
  );
  const port = await waitForAddress(owner, join(profile, "WebDriverBiDiServer.json"), {
    seconds: startLimitSeconds,
    read: readPort,
  });
  await openRelay(run, { browserPort: port, ownPort: Number(port) }, cleanUp);
  const browser = await firefox.launch({
    channel: "moz-firefox",
    executablePath: join(import.meta.dirname, "windows/firefox/announce-address.ts"),
    env: { ...process.env, FIREFOX_PORT: port },
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
  cleanUp.defer(() => browser.close());
  return browser;
}
