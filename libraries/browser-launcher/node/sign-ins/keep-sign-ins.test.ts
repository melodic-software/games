import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before, mock } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import type { BrowserContext, Page } from "playwright-core";

import { startLocalProfile } from "../browsers/local-chromium.ts";
import { findNewestChromium } from "../newest-chromium.ts";
import { keepSignIns } from "./keep-sign-ins.ts";
import { forgetSnapshots, openFolder, placesIn, readSnapshot, writeSnapshot } from "./snapshots.ts";

const skip = !findNewestChromium() && "Run: npx playwright-core install chromium";
const pollMilliseconds = 25;
const patienceMilliseconds = 15_000;
const savedMilliseconds = 1500;
const siteMilliseconds = 300;
const hourMilliseconds = 3_600_000;

const scratch = mkdtempSync(join(tmpdir(), "sign-ins-"));
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 10 }));

const site = "http://one.test";
const other = "http://two.test";
const lasting = "Max-Age=864000; Path=/; HttpOnly";
const signInSite = "http://login.shop.test";
const signOutSite = "http://www.shop.test";
const siteWithLongName = `http://${["a", "b", "c"].map((letter) => letter.repeat(63)).join(".")}.${"d".repeat(40)}.test`;
function cookiesFor(url: string): string[] {
  switch (url) {
    case "/sign-in":
      return [`lasting=1; ${lasting}`, "session=1; Path=/; HttpOnly"];
    case "/sign-out":
      return ["lasting=; Max-Age=0; Path=/", "session=; Max-Age=0; Path=/"];
    case "/sign-in-everywhere":
      return [`shop=1; Domain=shop.test; ${lasting}`];
    case "/sign-out-everywhere":
      return ["shop=; Domain=shop.test; Max-Age=0; Path=/", "visited=1; Domain=shop.test; Path=/"];
    case "/visit":
    case "/visit-again":
      return [`visited=${url}; Path=/`];
    default:
      return [];
  }
}
function scriptFor(url: string): string {
  switch (url) {
    case "/popup":
      return "localStorage.setItem('token', 'popup'); close();";
    case "/database":
      return `const opening = indexedDB.open("auth");
        opening.onupgradeneeded = () => opening.result.createObjectStore("plain").put("popup", "id");`;
    default:
      return "";
  }
}
const requests: string[] = [];
const server = createServer(({ url = "", headers }, response) => {
  requests.push(`${headers.host}${url}`);
  response.setHeader("content-type", "text/html");
  response.setHeader("set-cookie", cookiesFor(url));
  if (url === "/to-other") {
    response.writeHead(302, { location: other }).end();
    return;
  }
  if (url === "/sign-out-everywhere") {
    response.writeHead(302, { location: signInSite }).end();
    return;
  }
  const seen = JSON.stringify(headers.cookie ?? "");
  const atOnce = scriptFor(url);
  response.end(
    `<script>atStart = { cookies: ${seen}, token: localStorage.getItem("token") }; ${atOnce}</script>`,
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

async function openWindow(
  folder: string,
  cleanUp: AsyncDisposableStack,
  prepare: (page: Page) => Promise<void> = async () => undefined,
): Promise<Opened> {
  const { port } = server.address() as AddressInfo;
  const args = [
    `--host-resolver-rules=MAP *.test 127.0.0.1:${port}`,
    `--unsafely-treat-insecure-origin-as-secure=${site}`,
  ];
  const browser = await startLocalProfile({ args }, cleanUp);
  const context = browser.contexts()[0] as BrowserContext;
  const told: string[] = [];
  await prepare(context.pages()[0] as Page);
  await keepSignIns({ context, folder, tell: (problem) => void told.push(problem) }, cleanUp);
  return { context, told, page: context.pages()[0] as Page, kill: () => browser.close() };
}

function newFolder(): string {
  const folder = join(mkdtempSync(join(scratch, "state-")), "toolbox", "sign-ins");
  openFolder(folder);
  return folder;
}

async function until(holds: () => boolean | Promise<boolean>, limit = patienceMilliseconds) {
  const startedAt = Date.now();
  while (!(await holds())) {
    assert.ok(Date.now() - startedAt < limit, `It did not happen within ${limit} ms`);
    await wait(pollMilliseconds);
  }
  return Date.now() - startedAt;
}

const whatIsKept = (folder: string): string =>
  placesIn(folder)
    .map((place) => `${place} ${JSON.stringify(readSnapshot(folder, place, assert.fail))}`)
    .join("\n");

const statSnapshot = (folder: string, place: string): number =>
  statSync(join(folder, `${encodeURIComponent(place)}.json`)).mtimeMs;
const keeps = (folder: string, ...parts: string[]): boolean =>
  parts.every((part) => whatIsKept(folder).includes(part));
const wholeSignIn = ["lasting", "session", '"token"', '"plain"', '"by-path"', '"id","someone"'];

const tokenOf = (origin: string, value: string): string =>
  JSON.stringify({
    cookies: [],
    origins: [{ origin, localStorage: [{ name: "token", value }], indexedDB: [] }],
  });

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
  const folder = newFolder();
  const first = await openWindow(folder, cleanUp);
  await first.page.goto(`${site}/sign-in`);
  await storeUser(first.page, "someone");
  const took = await until(() => keeps(folder, ...wholeSignIn));
  await first.kill();
  assert.deepEqual(first.told, []);
  assert.ok(took < savedMilliseconds, `It took ${took} ms`);

  const later = await Promise.all([1, 2, 3].map(() => openWindow(folder, cleanUp)));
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

test("windows that are open at once keep every site, and the newest state of the same one", {
  skip,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const folder = newFolder();
  const names = ["one", "two", "three"];
  const windows = await Promise.all(
    names.map(async (name) => ({ name, page: (await openWindow(folder, cleanUp)).page })),
  );
  await Promise.all(
    windows.map(async ({ name, page }) => {
      await page.goto(`http://${name}.test/sign-in`);
      await storeUser(page, name);
    }),
  );
  const isWhole = (name: string): boolean =>
    [`${name}.test {"cookies":[{`, `http://${name}.test {`, `"id","${name}"`].every((part) =>
      whatIsKept(folder).includes(part),
    );
  await until(() => names.every(isWhole));

  const [, , third] = windows;
  await third?.page.goto(site);
  await third?.page.evaluate(() => localStorage.setItem("token", "newest"));
  await until(() => whatIsKept(folder).includes("newest"));
  const { page } = await openWindow(folder, cleanUp);
  await page.goto(site);
  assert.equal((await atStart(page)).token, "newest");
});

test("a window that was open before a sign-in gets it on its first visit", { skip }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const folder = newFolder();
  const older = await openWindow(folder, cleanUp);
  const { page } = await openWindow(folder, cleanUp);
  await page.goto(`${site}/sign-in`);
  await storeUser(page, "someone");
  await until(() => keeps(folder, ...wholeSignIn));

  await older.page.goto(site);
  const { cookies, token } = await atStart(older.page);
  assert.match(cookies, /lasting=1/);
  assert.equal(token, "someone");
  assert.deepEqual(await readUsers(older.page), ["someone", "someone 0"]);
});

test("a window that knows a site signed out does not undo the sign-in of another window", {
  skip,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const folder = newFolder();
  const older = await openWindow(folder, cleanUp);
  await older.page.goto(`${site}/visit`);
  await older.page.evaluate(() => localStorage.setItem("visits", "1"));
  await until(() => keeps(folder, '"/visit"', '"visits"'));
  const { page } = await openWindow(folder, cleanUp);
  await page.goto(`${site}/sign-in`);
  await storeUser(page, "someone");
  await until(() => keeps(folder, ...wholeSignIn));

  await older.page.goto(`${site}/visit-again`);
  await older.page.evaluate(() => localStorage.setItem("visits", "2"));
  await until(() => keeps(folder, '"/visit-again"', '"value":"2"'));
  await wait(savedMilliseconds);
  assert.ok(keeps(folder, ...wholeSignIn));
});

test("a visit that changes nothing writes nothing over the state of another window", {
  skip,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const folder = newFolder();
  const first = await openWindow(folder, cleanUp);
  await first.page.goto(`${site}/sign-in`);
  await storeUser(first.page, "someone");
  await until(() => keeps(folder, ...wholeSignIn));
  await wait(savedMilliseconds);
  await first.kill();
  const writtenAt = () => placesIn(folder).map((place) => [place, statSnapshot(folder, place)]);
  const before = writtenAt();

  const { page } = await openWindow(folder, cleanUp);
  await page.goto(site);
  await page.goto(`${site}/again`);
  await wait(savedMilliseconds);
  assert.deepEqual(writtenAt(), before);
});

test("a sign-out counts, also when the window closes at once", { skip }, async () => {
  const signOuts: ((page: Page) => Promise<unknown>)[] = [
    (page) => page.goto(`${site}/sign-out`),
    async (page) => {
      await page.evaluate(() => localStorage.clear());
      await wait(100);
    },
  ];
  for (const [index, signOut] of signOuts.entries()) {
    await using cleanUp = new AsyncDisposableStack();
    const folder = newFolder();
    const { page, kill, told } = await openWindow(folder, cleanUp);
    await page.goto(`${site}/sign-in`);
    await page.evaluate(() => localStorage.setItem("token", "someone"));
    await until(() => keeps(folder, "lasting", "someone"));
    await wait(siteMilliseconds);
    await signOut(page);
    await kill();
    assert.ok(!keeps(folder, ["lasting", "someone"][index] ?? ""));
    assert.deepEqual(told, []);
  }
});

test("a page that stores all the time holds back no sign-in and no other tab", {
  skip,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const folder = newFolder();
  const { context, page } = await openWindow(folder, cleanUp);
  await page.goto(site);
  await storeUser(page, "someone");
  await page.evaluate(() => {
    setInterval(() => {
      for (let index = 0; index < 200; index += 1) {
        localStorage.setItem(`busy${index}`, `${Math.random()}`);
      }
      const opening = indexedDB.open("auth");
      opening.onsuccess = () => {
        const work = opening.result.transaction("plain", "readwrite");
        work.objectStore("plain").put(Date.now(), "busy");
        work.oncomplete = () => opening.result.close();
      };
    }, 5);
  });
  await until(() => whatIsKept(folder).includes('"busy"'));
  const next = await context.newPage();
  const askedAt = Date.now();
  await next.goto(`${other}/sign-in`);
  assert.ok(Date.now() - askedAt < savedMilliseconds, `It took ${Date.now() - askedAt} ms`);
  await until(() => whatIsKept(folder).includes("two.test"), savedMilliseconds);
});

test("a clock that is set back stops nothing", { skip }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const folder = newFolder();
  const { page } = await openWindow(folder, cleanUp);
  await page.goto(`${site}/sign-in`);
  await until(() => whatIsKept(folder).includes("lasting"));
  const now = Date.now;
  using _clock = { [Symbol.dispose]: () => mock.restoreAll() };
  mock.method(Date, "now", () => now() - hourMilliseconds);
  await storeUser(page, "someone");
  await until(() => /"id","someone"/.test(whatIsKept(folder)));
});

test("a page waits for the storage of its site, also in a new tab or sent there by another site", {
  skip,
}, async () => {
  const visits: ((opened: Opened) => Promise<Page>)[] = [
    async ({ page }) => {
      await page.goto(other);
      return page;
    },
    async ({ page }) => {
      await page.goto(`${site}/to-other`);
      return page;
    },
    async ({ page, context }) => {
      await page.goto(site);
      const opening = context.waitForEvent("page");
      await page.evaluate((address) => void window.open(address, "", "noopener"), other);
      const popup = await opening;
      await popup.waitForLoadState();
      return popup;
    },
  ];
  await using cleanUp = new AsyncDisposableStack();
  const folder = newFolder();
  writeSnapshot(folder, other, tokenOf(other, "someone"));
  for (const visit of visits) {
    const page = await visit(await openWindow(folder, cleanUp));
    assert.equal(page.url(), `${other}/`);
    assert.equal((await atStart(page)).token, "someone");
  }
});

test("what a page stored before anybody watched is kept too", { skip }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const folder = newFolder();
  await openWindow(folder, cleanUp, async (page) => {
    await page.goto(site);
    await storeUser(page, "someone");
  });
  await until(() => keeps(folder, '"token"', '"id","someone"'));
});

test("what a popup stores at its very start is kept, also when it closes at once", {
  skip,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const folder = newFolder();
  const { page } = await openWindow(folder, cleanUp);
  await page.goto(site);
  await page.evaluate((address) => void window.open(address), `${other}/popup`);
  await until(() => keeps(folder, '"token"', "popup"));
  await page.evaluate((address) => void window.open(address), "http://three.test/database");
  await until(() => keeps(folder, "three.test", '"auth"'));
});

test("databases of more than 5 MB go, the rest of the site stays, and the person hears of it once", {
  skip,
}, async () => {
  for (const isRandom of [true, false]) {
    await using cleanUp = new AsyncDisposableStack();
    const folder = newFolder();
    const { page, told } = await openWindow(folder, cleanUp);
    await page.goto(`${site}/sign-in`);
    await storeUser(page, "someone");
    await until(() => whatIsKept(folder).includes('"id","someone"'));
    for (const name of ["big", "bigger"]) {
      await page.evaluate(
        async ({ name, isRandom }) => {
          const block = () =>
            isRandom
              ? btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(37_500))))
              : "x".repeat(50_000);
          const text = Array.from({ length: 300 }, block).join("");
          await new Promise<void>((done) => {
            const opening = indexedDB.open("auth");
            opening.onsuccess = () => {
              const work = opening.result.transaction("plain", "readwrite");
              work.objectStore("plain").put(text, name);
              work.oncomplete = () => {
                opening.result.close();
                done();
              };
            };
          });
        },
        { name, isRandom },
      );
      await until(() => !whatIsKept(folder).includes('"id","someone"'));
    }
    assert.ok(keeps(folder, "lasting", '"token"'));
    assert.equal(told.length, 1);
    assert.match(told.join(), /5 MB/);
    const next = await openWindow(folder, cleanUp);
    await next.page.goto(site);
    assert.deepEqual(await readUsers(next.page), []);
    assert.equal((await atStart(next.page)).token, "someone");
  }
});

test("after forgetting, an open window keeps nothing more, not even at a new place", {
  skip,
}, async () => {
  for (const host of ["one.test", undefined]) {
    await using cleanUp = new AsyncDisposableStack();
    const folder = newFolder();
    const { page, told } = await openWindow(folder, cleanUp);
    await page.goto(`${site}/sign-in`);
    await until(() => keeps(folder, "lasting"));
    await wait(siteMilliseconds);
    forgetSnapshots(folder, host);
    await storeUser(page, "someone");
    await page.goto("http://new.one.test/sign-in");
    await wait(savedMilliseconds);
    assert.equal(whatIsKept(folder), "");
    assert.equal(told.length, 1);

    const next = await openWindow(folder, cleanUp);
    await next.page.goto(`${site}/visit`);
    await until(() => keeps(folder, '"/visit"'));
    await page.goto(`${site}/sign-in`);
    await page.goto(`${site}/visit-again`);
    await wait(savedMilliseconds);
    assert.ok(!keeps(folder, "lasting") && !keeps(folder, '"/visit-again"'));
  }
});

test("a sign-out counts, also when it leads to another host of the same domain", {
  skip,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const folder = newFolder();
  const first = await openWindow(folder, cleanUp);
  await first.page.goto(`${signOutSite}/sign-in-everywhere`);
  await until(() => keeps(folder, '"shop"'));
  await first.kill();

  const { page, context } = await openWindow(folder, cleanUp);
  await page.goto(`${signOutSite}/sign-out-everywhere`);
  assert.equal(page.url(), `${signInSite}/`);
  assert.equal((await atStart(page)).cookies, "visited=1");
  await until(() => keeps(folder, '"visited"'));
  assert.ok(!keeps(folder, '"shop"'));
  assert.equal((await context.cookies()).length, 1);
});

test("what a page stores just before it leaves for another site is kept", { skip }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const folder = newFolder();
  const { page } = await openWindow(folder, cleanUp);
  await page.goto(site);
  await page.evaluate((address) => {
    localStorage.setItem("visits", "1");
    setTimeout(() => {
      localStorage.setItem("token", "just before");
      location.href = address;
    }, 30);
  }, other);
  await page.waitForURL(`${other}/`);
  await until(() => keeps(folder, "just before"));
});

test("a tab is still watched after another tab of the same site closed", { skip }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const folder = newFolder();
  const { page, context } = await openWindow(folder, cleanUp);
  const second = await context.newPage();
  await Promise.all([page.goto(site), second.goto(site)]);
  await Promise.all(
    [page, second].map((tab, index) =>
      tab.evaluate((name) => localStorage.setItem(name, "1"), `visits${index}`),
    ),
  );
  await until(() => keeps(folder, "visits0", "visits1"));
  await wait(savedMilliseconds);
  await second.close();
  await wait(savedMilliseconds);
  await page.evaluate(() => localStorage.setItem("token", "1"));
  await until(() => keeps(folder, '"token"'), savedMilliseconds);
});

test("a site that cannot be saved holds back no other", { skip }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const folder = newFolder();
  const { page, told } = await openWindow(folder, cleanUp);
  await page.goto(`${siteWithLongName}/sign-in`);
  await page.goto(`${other}/sign-in`);
  await until(() => keeps(folder, "two.test"));
  assert.equal(told.length, 1);
  assert.doesNotMatch(told.join(), /\.test/);
});

test("a page opens in the end, also when the browser never takes what is kept", {
  skip,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const folder = newFolder();
  const { page, context } = await openWindow(folder, cleanUp);
  mock.method(context, "addCookies", () => new Promise(() => undefined));
  writeSnapshot(folder, "one.test", '{"cookies":[],"origins":[]}');
  await page.goto(site);
  assert.equal(page.url(), `${site}/`);
});

test("a damaged or refused sign-in holds back no other, and is reported without its contents", {
  skip,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const folder = newFolder();
  const first = await openWindow(folder, cleanUp);
  await first.page.goto(`${site}/sign-in`);
  await until(() => whatIsKept(folder).includes("lasting"));
  await first.kill();
  writeSnapshot(folder, "damaged.test", "my-secret");
  writeSnapshot(folder, "refused.test", '{"cookies":[{"name":"my-secret"}],"origins":[]}');
  writeSnapshot(folder, other, '{"cookies":[],"origins":[{"origin":"my-secret"}]}');
  const { page, told } = await openWindow(folder, cleanUp);
  await page.goto(other);
  await page.goto(site);
  assert.match((await atStart(page)).cookies, /lasting/);
  assert.ok(told.length > 0);
  assert.doesNotMatch(told.join(), /my-secret|\.test/);
});

test("a site that cannot be reached loses nothing", { skip }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const folder = newFolder();
  const { page } = await openWindow(folder, cleanUp);
  await page.goto(`${site}/sign-in`);
  await storeUser(page, "someone");
  await until(() => keeps(folder, ...wholeSignIn));
  await page.route("**/*", (route) => route.abort());
  await assert.rejects(page.goto(`${site}/again`));
  await wait(savedMilliseconds);
  assert.ok(keeps(folder, ...wholeSignIn));
});

test("nothing of this computer is kept", { skip }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const folder = newFolder();
  const { page } = await openWindow(folder, cleanUp);
  const { port } = server.address() as AddressInfo;
  for (const host of ["localhost", "127.0.0.1", "project.localhost"]) {
    await page.goto(`http://${host}:${port}/sign-in`);
    await storeUser(page, "someone");
  }
  await page.goto(`${site}/sign-in`);
  await until(() => whatIsKept(folder).includes("one.test"));
  await wait(siteMilliseconds);
  assert.deepEqual(placesIn(folder), ["one.test"]);
});
