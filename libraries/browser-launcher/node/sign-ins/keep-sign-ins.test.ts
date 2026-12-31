import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import type { BrowserContext, Page } from "playwright-core";

import { startLocalProfile } from "../browsers/local-chromium.ts";
import { findNewestChromium } from "../newest-chromium.ts";
import { keepSignIns } from "./keep-sign-ins.ts";
import { openSignInFile } from "./sign-in-file.ts";

const skip = !findNewestChromium() && "Run: npx playwright-core install chromium";
const pollMilliseconds = 25;
const patienceMilliseconds = 15_000;
const savedMilliseconds = 1500;
const siteMilliseconds = 300;

const scratch = mkdtempSync(join(tmpdir(), "sign-ins-"));
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 10 }));

const site = "http://one.test";
const lasting = "Max-Age=864000; Path=/; HttpOnly";
const sitesWithToken = Array.from({ length: 24 }, (_, index) => `http://site${index}.test`);
const lastSite = sitesWithToken.at(-1) ?? "";
function cookiesFor(url: string, cookies: string): string[] {
  switch (url) {
    case "/cookie/one":
      return ["one=1; Path=/"];
    case "/cookie/two":
      return ["two=1; Path=/"];
    case "/cookie/three":
      return ["three=1; Path=/"];
    case "/sign-in":
      return [`lasting=1; ${lasting}`, "session=1; Path=/; HttpOnly"];
    case "/renew":
      // Why: many sites renew the cookie of whoever still has one.
      return cookies.includes("lasting") ? [`lasting=${Date.now()}; ${lasting}`] : [];
    case "/sign-out":
      return ["lasting=; Max-Age=0; Path=/", "session=; Max-Age=0; Path=/"];
    default:
      return [];
  }
}
const requests: string[] = [];
const server = createServer(({ url = "", headers }, response) => {
  requests.push(`${headers.host}${url}`);
  const cookies = headers.cookie ?? "";
  response.setHeader("content-type", "text/html");
  response.setHeader("set-cookie", cookiesFor(url, cookies));
  if (url === "/to-last-site") {
    response.writeHead(302, { location: lastSite }).end();
    return;
  }
  const seen = JSON.stringify(cookies);
  response.end(
    `<script>atStart = { cookies: ${seen}, token: localStorage.getItem("token") }</script>`,
  );
});
before(() => new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening)));
after(() => {
  server.close();
  server.closeAllConnections();
});

interface Opened {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly told: string[];
  readonly kill: () => Promise<void>;
}

async function openWindow(path: string, cleanUp: AsyncDisposableStack): Promise<Opened> {
  const { port } = server.address() as AddressInfo;
  const args = [
    `--host-resolver-rules=MAP *.test 127.0.0.1:${port}`,
    `--unsafely-treat-insecure-origin-as-secure=${site}`,
  ];
  const browser = await startLocalProfile({ args }, cleanUp);
  const context = browser.contexts()[0] as BrowserContext;
  const told: string[] = [];
  const tell = (problem: string) => void told.push(problem);
  await keepSignIns({ context, path, tell, file: openSignInFile(path, tell) }, cleanUp);
  return { context, told, page: context.pages()[0] as Page, kill: () => browser.close() };
}

const newFile = (): string => join(mkdtempSync(join(scratch, "state-")), "toolbox", "file.sqlite");

async function until(holds: () => boolean | Promise<boolean>, limit = patienceMilliseconds) {
  const startedAt = Date.now();
  while (!(await holds())) {
    assert.ok(Date.now() - startedAt < limit, `It did not happen within ${limit} ms`);
    await wait(pollMilliseconds);
  }
  return Date.now() - startedAt;
}

const whatIsKept = (path: string): string => {
  const file = openSignInFile(path, assert.fail);
  const lines = file
    .places()
    .map((place) => `${place.scope} ${place.name} ${file.readOne(place)?.value} ${place.stamp}`);
  file.close();
  return lines.join("\n");
};

async function storeUser(page: Page, user: string): Promise<void> {
  await page.evaluate(async (value) => {
    localStorage.setItem("token", value);
    sessionStorage.setItem("tab", value);
    await new Promise<void>((done, failed) => {
      const opening = indexedDB.open("auth", 3);
      opening.onupgradeneeded = () => {
        opening.result.createObjectStore("plain");
        opening.result.createObjectStore("by-path", { keyPath: "user.id" }).createIndex("at", "at");
      };
      opening.onerror = failed;
      opening.onsuccess = () => {
        const work = opening.result.transaction(["plain", "by-path"], "readwrite");
        work.objectStore("plain").put(new Date(0), value);
        work.objectStore("by-path").put({ user: { id: value }, at: new Date(0) });
        work.oncomplete = () => {
          opening.result.close();
          done();
        };
      };
    });
  }, user);
}

const readUsers = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const { databases } = await indexedDB.databases().then((all) => ({ databases: all }));
    if (databases.length === 0) {
      return [];
    }
    return new Promise((done, failed) => {
      const opening = indexedDB.open("auth");
      opening.onerror = failed;
      opening.onsuccess = () => {
        const work = opening.result.transaction(["plain", "by-path"]);
        const keys = work.objectStore("plain").getAllKeys();
        const records = work.objectStore("by-path").index("at").getAll();
        work.oncomplete = () => {
          opening.result.close();
          done([
            ...keys.result.map(String),
            ...records.result.map(({ user, at }) => `${user.id} ${at.getTime()}`),
          ]);
        };
      };
    });
  });

const atStart = (page: Page) =>
  page.evaluate(
    () => (globalThis as unknown as { atStart: { cookies: string; token: string } }).atStart,
  );

test("a sign-in is there in the next windows, also after a kill, and before the site asks", {
  skip,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const path = newFile();
  const first = await openWindow(path, cleanUp);
  await first.page.goto(`${site}/sign-in`);
  await storeUser(first.page, "someone");
  const wanted = ['"lasting"', '"session"', "token", '"by-path",["someone"]', '"plain","someone"'];
  const took = await until(() => wanted.every((part) => whatIsKept(path).includes(part)));
  await first.kill();
  assert.ok(took < savedMilliseconds, `It took ${took} ms`);

  const later = await Promise.all([1, 2, 3].map(() => openWindow(path, cleanUp)));
  for (const { context, page, told } of later) {
    const pages: Page[] = [];
    context.on("page", (one) => pages.push(one));
    requests.length = 0;
    await page.goto(site);
    const { cookies, token } = await atStart(page);
    assert.match(cookies, /lasting=1.*session=1|session=1.*lasting=1/);
    assert.equal(token, "someone");
    assert.deepEqual(await readUsers(page), ["someone", "someone 0"]);
    assert.equal(await page.evaluate(() => sessionStorage.getItem("tab")), null);
    assert.deepEqual(
      requests.filter((one) => !one.endsWith("favicon.ico")),
      ["one.test/"],
    );
    assert.deepEqual([pages.length, context.pages().length], [0, 1]);
    assert.deepEqual(told, []);
  }
});

test("windows that save at once lose nothing of each other", { skip }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const path = newFile();
  const names = ["one", "two", "three"];
  const windows = await Promise.all(
    names.map(async (name) => ({ name, page: (await openWindow(path, cleanUp)).page })),
  );
  await Promise.all(
    windows.map(async ({ name, page }) => {
      await page.goto(`${site}/cookie/${name}`);
      await storeUser(page, name);
      await page.goto(`http://${name}.test/sign-in`);
    }),
  );
  const wanted = names.flatMap((name) => [
    `cookies ["one.test","/","${name}",`,
    `cookies ["${name}.test","/","lasting",`,
    `databases ${site} ["auth","by-path",["${name}"]]`,
    `databases ${site} ["auth","plain","${name}"]`,
  ]);
  await until(() => wanted.every((part) => whatIsKept(path).includes(part)));
});

test("a cookie that only a script sets is kept, though no request follows", { skip }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const path = newFile();
  const { page } = await openWindow(path, cleanUp);
  await page.goto(site, { waitUntil: "networkidle" });
  await page.evaluate(() =>
    cookieStore.set({ name: "script", value: "1", expires: Date.now() + 9e6 }),
  );
  await until(() => whatIsKept(path).includes('"script"'));
});

test("a page that stores all the time holds back no sign-in", { skip }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const path = newFile();
  const { context, page } = await openWindow(path, cleanUp);
  await page.goto(site);
  await storeUser(page, "someone");
  await page.evaluate(() => {
    setInterval(() => {
      const opening = indexedDB.open("auth");
      opening.onsuccess = () => {
        const work = opening.result.transaction("plain", "readwrite");
        work.objectStore("plain").put(Date.now(), "busy");
        work.oncomplete = () => opening.result.close();
      };
    }, 50);
  });
  await until(() => whatIsKept(path).includes('"busy"'));
  await wait(patienceMilliseconds / 3);
  const other = await context.newPage();
  await other.goto("http://two.test/sign-in");
  await until(() => whatIsKept(path).includes("two.test"), savedMilliseconds);
});

test("a sign-out counts, and another window with an older state does not undo it", {
  skip,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const path = newFile();
  const first = await openWindow(path, cleanUp);
  await first.page.goto(`${site}/sign-in`);
  await storeUser(first.page, "someone");
  await until(() => whatIsKept(path).includes("by-path"));
  const older = await openWindow(path, cleanUp);
  await older.page.goto(`${site}/renew`);
  assert.match((await atStart(older.page)).cookies, /lasting/);

  await first.page.goto(`${site}/sign-out`);
  await first.page.evaluate(async () => {
    localStorage.clear();
    await new Promise((done) => {
      indexedDB.deleteDatabase("auth").onsuccess = done;
    });
  });
  const isSignedOut = () => !/lasting|session|token|someone/.test(whatIsKept(path));
  await until(isSignedOut);
  await older.page.evaluate(async () => {
    await new Promise<void>((done) => {
      const opening = indexedDB.open("auth");
      opening.onsuccess = () => {
        const work = opening.result.transaction("plain", "readwrite");
        work.objectStore("plain").put("renewed", "someone");
        work.oncomplete = () => done();
      };
    });
  });
  await until(async () => (await older.context.cookies()).length === 0);
  await until(() => older.page.evaluate(() => localStorage.length === 0));
  await older.page.goto(`${site}/renew`);
  await wait(savedMilliseconds);
  assert.ok(isSignedOut(), whatIsKept(path));

  await older.page.goto(`${site}/sign-in`);
  await until(() => whatIsKept(path).includes("lasting"));
});

function keepTokens(path: string): void {
  const file = openSignInFile(path, assert.fail);
  file.save(sitesWithToken.map((one) => ({ scope: `local ${one}`, name: "token", value: one })));
  file.close();
}

test("a page waits for the storage of its site when another one sends it there", {
  skip,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const path = newFile();
  keepTokens(path);
  const { page } = await openWindow(path, cleanUp);
  await page.goto(`${site}/to-last-site`);
  assert.equal(page.url(), `${lastSite}/`);
  assert.equal((await atStart(page)).token, lastSite);
});

test("a page waits for the storage of its site, and no other request does", { skip }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const path = newFile();
  keepTokens(path);
  const { page, context } = await openWindow(path, cleanUp);
  await page.goto(lastSite);
  assert.equal((await atStart(page)).token, lastSite);
  const popup = context.waitForEvent("page");
  await page.evaluate((address) => void window.open(address), sitesWithToken.at(-2));
  const opened = await popup;
  await opened.waitForLoadState();
  assert.equal((await atStart(opened)).token, sitesWithToken.at(-2));
});

test("a site that cannot be reached loses nothing", { skip }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const path = newFile();
  const { page } = await openWindow(path, cleanUp);
  await page.goto(`${site}/sign-in`);
  await storeUser(page, "someone");
  const wanted = ["session", "token", "by-path"];
  await until(() => wanted.every((part) => whatIsKept(path).includes(part)));
  await page.route("**/*", (route) => route.abort());
  await assert.rejects(page.goto(`${site}/again`));
  await wait(savedMilliseconds);
  assert.ok(wanted.every((part) => whatIsKept(path).includes(part)));
});

test("nothing of this computer is kept", { skip }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const path = newFile();
  const { page } = await openWindow(path, cleanUp);
  const { port } = server.address() as AddressInfo;
  for (const host of ["localhost", "127.0.0.1", "project.localhost"]) {
    await page.goto(`http://${host}:${port}/sign-in`);
    await storeUser(page, "someone");
  }
  await page.goto(`${site}/sign-in`);
  await until(() => whatIsKept(path).includes("one.test"));
  await wait(siteMilliseconds);
  assert.doesNotMatch(whatIsKept(path), /localhost|127\.0\.0\.1|someone/);
});

test("windows that nobody works in stay quiet", { skip }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const path = newFile();
  const first = await openWindow(path, cleanUp);
  const second = await openWindow(path, cleanUp);
  await second.page.goto(site);
  await first.page.goto(`${site}/sign-in`);
  await storeUser(first.page, "someone");
  await until(async () => (await second.context.cookies()).length === 2);
  await until(() => second.page.evaluate(() => localStorage.length === 1));
  await wait(savedMilliseconds);
  const before = whatIsKept(path);
  await wait(2 * savedMilliseconds);
  assert.equal(whatIsKept(path), before);
});
