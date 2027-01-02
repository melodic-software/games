import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import type { PersistentProfile } from "../browser-adapter.ts";
import { persistentProfile } from "./local-chromium.ts";
import { openPersistentWindow } from "./open-window.ts";

const pictures = process.env["TRIAL_SCREEN"] ?? tmpdir();
const inSteps = ["--no-sandbox", "--ozone-platform=x11", "--window-size=900,600"];
const tell = (...words: unknown[]): boolean =>
  process.stdout.write(`${words.map((one) => JSON.stringify(one)).join(" ")}\n`);

const usual = persistentProfile(mkdtempSync(join(tmpdir(), "persistent-")));
const profile: PersistentProfile = {
  ...usual,
  reachBrowser: (words, cleanUp) => usual.reachBrowser([...inSteps, ...words], cleanUp),
};
const shell = (script: string): string => {
  const { stdout, stderr } = spawnSync("sh", ["-c", script], { encoding: "utf8" });
  return `${stdout}${stderr}`.trim();
};
const shoot = (name: string): string => shell(`import -window root ${pictures}/${name}.png`);
const runningBrowser = (): number | undefined => {
  try {
    return Number(readlinkSync(join(profile.folder, "SingletonLock")).split("-").at(-1));
  } catch {
    return undefined;
  }
};
async function endsWithin(ms: number): Promise<boolean> {
  const processId = runningBrowser();
  const deadline = Date.now() + ms;
  while (existsSync(`/proc/${processId}`) && Date.now() < deadline) {
    await pause(50);
  }
  return !existsSync(`/proc/${processId}`);
}
async function open() {
  const cleanUp = new AsyncDisposableStack();
  const browser = await openPersistentWindow(profile, cleanUp);
  const [context] = browser.contexts();
  const [page] = context?.pages() ?? [];
  if (!context || !page) {
    throw new Error("no window");
  }
  return { context, page, end: () => cleanUp.disposeAsync() };
}

const first = await open();
await first.page.goto("data:text/html,<title>first</title><h1>The first page");
const inWindow = await first.context.newCDPSession(first.page);
await inWindow.send("Target.createTarget", {
  url: "data:text/html,<title>second</title><h1>The second page",
});
await pause(4000);
tell("before", shoot("before"));
const find = "xdotool search --onlyvisible --name Chrom";
tell("windows", shell(`${find} getwindowname %@`));
tell("keys", shell(`${find} windowfocus --sync && sleep 1 && xdotool key ctrl+shift+w`));
tell("the browser ended after the person closed the window", await endsWithin(20_000));
await first.end();

const later = await open();
await pause(3000);
const session = await later.context.newCDPSession(later.page);
const { targetInfos } = await session.send("Target.getTargets");
tell(
  "pages at the next start",
  targetInfos.filter(({ type }) => type === "page").map(({ url }) => url),
);
tell("after", shoot("after"));
await later.end();
tell("the browser ended after the tool", await endsWithin(20_000));
process.exit(0);
