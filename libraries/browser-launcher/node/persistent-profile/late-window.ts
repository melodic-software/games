import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import { convertPath, findWindows } from "../browsers/windows-host/launcher.ts";
import { profileWithoutScreen } from "./fixtures/persistent-tool.ts";
import { openPersistentWindow } from "./open-window.ts";

const windows = findWindows();
const list =
  "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | ForEach-Object { $_.CommandLine }";
const countIn = (folder: string): number =>
  execFileSync(windows.powershell, ["-NoProfile", "-Command", list], { encoding: "utf8" })
    .split("\n")
    .filter((line) => line.includes(folder) && !line.includes("--type=")).length;

for (const limit of ["300", "900", "1500"]) {
  process.env["OPENING_LIMIT_MS"] = limit;
  const scratch = mkdtempSync(join(windows.temporaryFolder, "persistent-late-"));
  const parent = convertPath("-w", scratch);
  const profile = await profileWithoutScreen("windows-chrome", parent);
  await using cleanUp = new AsyncDisposableStack();
  const said = await openPersistentWindow(profile, cleanUp).then(
    () => "opened",
    ({ message }: Error) => message,
  );
  await pause(25_000);
  process.stdout.write(`LATE ${limit} ms: "${said}", browsers left: ${countIn(parent)}\n`);
}
