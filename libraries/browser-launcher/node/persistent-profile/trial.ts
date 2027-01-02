import { once } from "node:events";
import { lstatSync, mkdtempSync, readdirSync, readlinkSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import type { PersistentProfile } from "../browser-adapter.ts";
import { convertPath, findWindows } from "../browsers/windows-host/launcher.ts";
import { profileWithoutScreen } from "./fixtures/persistent-tool.ts";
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

async function restore(way: string): Promise<void> {
  const profile = await newProfile();
  const first = await open(profile);
  await first.page.goto(at("app.site.localhost", "/a"));
  const session = await first.context.newCDPSession(first.page);
  await session.send("Target.createTarget", { url: at("app.site.localhost", "/b") });
  const second = way.includes("two") ? await open(profile) : undefined;
  await second?.page.goto(at("app.site.localhost", "/second"));
  await pause(1500);
  await show(first, `${way} BEFORE`);
  if (way.startsWith("SIGTERM")) {
    process.kill(Number(readlinkSync(join(profile.folder, "SingletonLock")).split("-").at(-1)));
  } else {
    const whole = await first.window.newBrowserCDPSession();
    await whole.send("Browser.close").catch(() => undefined);
  }
  tell(way, "ended", await endedWithin(profile, 60_000), sessionsOf(profile));
  await first.end();
  await second?.end();
  const later = await open(profile);
  await pause(1500);
  await show(later, `${way} AFTER`);
  await later.end();
  tell(way, "ended after the tool:", await endedWithin(profile, 30_000));
}

async function partitions(): Promise<void> {
  const profile = await newProfile();
  const { page, context, end } = await open(profile);
  await page.goto(at("app.site.localhost", "/keep"));
  for (const [outer, inner] of [
    ["app.outer.localhost", "app.site.localhost"],
    ["outer.localhost", "site.localhost"],
    ["outer.localhost", "other.localhost"],
    ["app.site.localhost", "other.localhost"],
  ] as const) {
    await page.goto(at(outer, `/outer/${inner}`));
    await pause(800);
  }
  const settings = await context.newPage();
  await settings.goto("chrome://settings/content/all");
  const scripts = await settings.evaluate(async () => {
    const all = new Set<string>(performance.getEntriesByType("resource").map(({ name }) => name));
    const found: string[] = [];
    for (const name of [
      ...all,
      "chrome://settings/settings.js",
      "chrome://settings/lazy_load.js",
      "chrome://settings/lazy_load.rollup.js",
      "chrome://settings/settings.rollup.js",
      "chrome://settings/shared.rollup.js",
    ]) {
      const text = await fetch(name).then(
        (one) => one.text(),
        () => "",
      );
      for (const [hit] of text.matchAll(
        /.{0,120}"?(?:clearPartitionedUsage|clearUnpartitionedUsage|clearSiteGroupDataAndCookies|getAllSites)"?.{0,120}/g,
      )) {
        found.push(`${name}: ${hit}`);
      }
    }
    return found;
  });
  tell("SCRIPTS", scripts.join("\n"));
  const list = () =>
    settings.evaluate(async () => {
      const script = "chrome://resources/js/cr.js";
      const { addWebUiListener, sendWithPromise } = await import(script);
      return new Promise<string>((resolve) => {
        setTimeout(() => resolve("nothing told"), 5000);
        addWebUiListener("onStorageListFetched", (groups: unknown) =>
          resolve(JSON.stringify(groups, null, 1)),
        );
        void sendWithPromise("getAllSites");
      });
    });
  const before = await list();
  tell("LIST", before);
  for (const group of JSON.parse(before)) {
    for (const { origin, isPartitioned } of group.origins) {
      if (isPartitioned && /\/\/(?:app\.)?site\.localhost/.test(origin)) {
        tell("CLEAR", origin, group.groupingKey);
        await settings.evaluate(
          ([one, key]) => {
            const { chrome } = globalThis as unknown as {
              chrome: { send(name: string, given: unknown[]): void };
            };
            chrome.send("clearPartitionedUsage", [one, key]);
          },
          [origin, group.groupingKey] as const,
        );
      }
    }
  }
  for (const ms of [0, 200, 1000, 3000]) {
    await pause(ms);
    const groups: {
      groupingKey: string;
      origins: { origin: string; isPartitioned: boolean; usage: number }[];
    }[] = JSON.parse(await list());
    tell(
      "LATER",
      ms,
      groups.flatMap(({ groupingKey, origins }) =>
        origins.map((one) => `${groupingKey} ${one.origin} ${one.isPartitioned} ${one.usage}`),
      ),
    );
  }
  await end();
  tell("partitions ended", await endedWithin(profile, 30_000));
}

const work: Record<string, () => Promise<void>> = {
  "Browser.close one window": () => restore("Browser.close one window"),
  "Browser.close two windows": () => restore("Browser.close two windows"),
  ...(isLocal && { "SIGTERM two windows": () => restore("SIGTERM two windows") }),
  partitions,
};
for (const [what, run] of Object.entries(work)) {
  tell("=====", what);
  await run().catch((error) => tell(what, "FAILED", String(error?.stack)));
}
process.exit(0);
