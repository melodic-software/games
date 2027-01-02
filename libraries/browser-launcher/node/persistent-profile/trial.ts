import { spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import type { PersistentProfile } from "../browser-adapter.ts";
import { convertPath, findWindows } from "../browsers/windows-host/launcher.ts";
import { profileWithoutScreen } from "./fixtures/persistent-tool.ts";
import { persistentProfile } from "./local-chromium.ts";
import { openPersistentWindow } from "./open-window.ts";

const tell = (...words: unknown[]): boolean =>
  process.stdout.write(
    `${words.map((one) => (typeof one === "string" ? one : (JSON.stringify(one) ?? String(one)))).join(" ")}\n`,
  );
const browser = process.env["PERSISTENT_BROWSER"] ?? "local-chromium";
const isLocal = browser === "local-chromium";
const scratch = mkdtempSync(
  join(isLocal ? tmpdir() : findWindows().temporaryFolder, "persistent-"),
);
let made = 0;
async function newProfile(): Promise<PersistentProfile> {
  made += 1;
  const parent = isLocal ? join(scratch, String(made)) : `${convertPath("-w", scratch)}\\${made}`;
  return profileWithoutScreen(browser, parent);
}
const keep = `localStorage.setItem("token","1"); indexedDB.open("token");`;
const site = createServer(({ url = "", headers }, response) => {
  response.setHeader("content-type", "text/html");
  const port = (site.address() as AddressInfo).port;
  const [, what, inner] = url.split("/");
  if (what === "outer") {
    return response.end(`<title>outer</title><iframe src="http://${inner}:${port}/keep"></iframe>`);
  }
  if (what === "keep") {
    response.setHeader("set-cookie", [
      "__Host-part=1; Secure; Path=/; SameSite=None; Partitioned; Max-Age=86400",
    ]);
    return response.end(`<title>${headers.cookie ?? ""}</title><script>${keep}</script>`);
  }
  if (what === "a") {
    response.setHeader("set-cookie", "session=1");
  }
  return response.end(`<title>${headers.cookie ?? ""}</title>page`);
});
await once(site.listen(0, "127.0.0.1"), "listening");
const at = (host: string, path = ""): string =>
  `http://${host}:${(site.address() as AddressInfo).port}${path}`;

const isRunning = ({ folder }: PersistentProfile): boolean =>
  ["SingletonLock", "lockfile"].some((lock) =>
    lstatSync(join(folder, lock), { throwIfNoEntry: false }),
  );
async function endedWithin(profile: PersistentProfile, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (isRunning(profile) && Date.now() < deadline) {
    await pause(50);
  }
  return !isRunning(profile);
}
async function open(profile: PersistentProfile) {
  const cleanUp = new AsyncDisposableStack();
  const window = await openPersistentWindow(profile, cleanUp);
  const [context] = window.contexts();
  const [page] = context?.pages() ?? [];
  if (!context || !page) {
    throw new Error("no window");
  }
  return { window, context, page, end: () => cleanUp.disposeAsync() };
}
async function show(one: Awaited<ReturnType<typeof open>>, what: string): Promise<void> {
  const session = await one.window.newBrowserCDPSession();
  const { targetInfos } = await session.send("Target.getTargets");
  for (const { targetId, url } of targetInfos.filter(({ type }) => type === "page")) {
    const { windowId } = await session.send("Browser.getWindowForTarget", { targetId });
    tell(what, "window", windowId, url.slice(0, 60));
  }
  tell(
    what,
    "the tool sees",
    one.context.pages().map((page) => page.url().slice(0, 60)),
  );
}
const sessionsOf = ({ folder }: PersistentProfile): string[] => {
  try {
    return readdirSync(join(folder, "Toolbox", "Sessions"));
  } catch {
    return ["no folder"];
  }
};

type Variant = "as it is" | "a file in place of the folder" | "deleted before each start";
const isOnScreen = Boolean(process.env["TRIAL_SCREEN"]);

async function variantOf(variant: Variant): Promise<PersistentProfile> {
  const usual = isOnScreen
    ? persistentProfile(join(scratch, `screen-${variant.length}`))
    : await newProfile();
  const profile = isOnScreen
    ? {
        ...usual,
        reachBrowser: (words: readonly string[], cleanUp: AsyncDisposableStack) =>
          usual.reachBrowser(
            ["--no-sandbox", "--ozone-platform=x11", "--window-size=900,600", ...words],
            cleanUp,
          ),
      }
    : usual;
  const inProfile = join(profile.folder, "Toolbox");
  const sessions = join(inProfile, "Sessions");
  if (variant === "a file in place of the folder") {
    mkdirSync(inProfile, { recursive: true });
    writeFileSync(sessions, "");
  }
  if (variant !== "deleted before each start") {
    return profile;
  }
  return {
    ...profile,
    reachBrowser(words, cleanUp) {
      rmSync(sessions, { recursive: true, force: true });
      return profile.reachBrowser(words, cleanUp);
    },
  };
}

const shoot = (name: string): void => {
  const path = join(process.env["TRIAL_SCREEN"] ?? "", `${name}.png`);
  const { stderr } = spawnSync("sh", ["-c", 'import -window root "$0"', path], {
    encoding: "utf8",
  });
  tell("picture", name, stderr);
};

async function restore(way: string, variant: Variant): Promise<void> {
  const what = `${way}, ${variant}:`;
  const profile = await variantOf(variant);
  const first = await open(profile);
  await first.page.goto(at("app.site.localhost", "/a"));
  const session = await first.context.newCDPSession(first.page);
  await session.send("Target.createTarget", { url: at("app.site.localhost", "/b") });
  const second = way.includes("two") ? await open(profile) : undefined;
  await second?.page.goto(at("app.site.localhost", "/second"));
  await pause(way.includes("long") ? 30_000 : 1500);
  const processId = isLocal
    ? Number(readlinkSync(join(profile.folder, "SingletonLock")).split("-").at(-1))
    : 0;
  if (way.startsWith("the person")) {
    shoot(`${variant} before`.replaceAll(" ", "-"));
    const keys = spawnSync(
      "sh",
      [
        "-c",
        "xdotool search --onlyvisible --name Chrom getwindowname windowfocus --sync && sleep 1 && xdotool key ctrl+shift+w",
      ],
      { encoding: "utf8" },
    );
    tell(what, "xdotool", String(keys.status), keys.stdout, keys.stderr);
  } else {
    const whole = await first.window.newBrowserCDPSession();
    await whole.send("Browser.close").catch(() => undefined);
  }
  tell(what, "ended", await endedWithin(profile, 60_000), sessionsOf(profile));
  const lockGone = Date.now();
  while (isLocal && !way.includes("at once") && existsSync(`/proc/${processId}`)) {
    await pause(5);
  }
  tell(what, "the process ended later by", Date.now() - lockGone, "ms", sessionsOf(profile));
  await first.end();
  await second?.end();
  const later = await open(profile);
  await pause(1500);
  await show(later, `${what} AFTER`);
  if (isOnScreen) {
    shoot(`${variant} after`.replaceAll(" ", "-"));
  }
  await later.page.goto(at("app.site.localhost", "/c"));
  tell(what, "cookies", await later.page.title());
  await later.end();
  tell(what, "ended after the tool:", await endedWithin(profile, 20_000));
  try {
    const { sessions } = JSON.parse(
      readFileSync(join(profile.folder, "Toolbox", "Preferences"), "utf8"),
    );
    tell(what, "log of sessions", JSON.stringify(sessions).slice(0, 1500));
  } catch (error) {
    tell(what, String(error));
  }
}

const variants = [
  "as it is",
  "a file in place of the folder",
  "deleted before each start",
] as const;
const ways = isOnScreen
  ? ["the person closes the last window"]
  : [
      "Exit with one window",
      "Exit with two windows at once",
      "Exit with two windows",
      "Exit after a long time",
    ];
for (const way of ways) {
  for (const variant of variants) {
    tell("=====", way, variant);
    await restore(way, variant).catch((error) =>
      tell(way, variant, "FAILED", String(error?.stack)),
    );
  }
}
process.exit(0);
