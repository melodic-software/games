import { watch } from "node:fs";
import { basename, dirname } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import type { Browser, BrowserContext, CDPSession, Cookie, Page, Route } from "playwright-core";

import {
  cookieOf,
  databasesOf,
  type Entries,
  entriesOfCookies,
  entriesOfDatabases,
  localStorageOf,
  type Scope,
} from "./entries.ts";
import { changeLocalStorage, readDatabases, restoreSite } from "./hidden-tab.ts";
import { isThisComputer } from "./kept-sites.ts";
import { type Change, codeOf, type Kept, type Place, type SignInFile } from "./sign-in-file.ts";
import { watchStorage } from "./watch-storage.ts";

const own = { settleMilliseconds: 200 };
const ofOthers = { settleMilliseconds: 2000 };
const shareOfTime = 0.1;
const savedUpMilliseconds = 3000;
const lastTurnMilliseconds = 3000;
const sitesAtOnce = 4;
const millisecondsPerSecond = 1000;
const longAgo = 1;

export interface Given {
  readonly context: BrowserContext;
  readonly file: SignInFile;
  readonly path: string;
  readonly tell: (problem: string) => void;
}

type SiteScope = Exclude<Scope, "cookies">;
const siteIn = (scope: SiteScope): string => scope.slice(scope.indexOf(" ") + 1);
const isOfSite = (scope: Scope): scope is SiteScope => scope !== "cookies";
const isLocal = (scope: Scope): boolean => scope.startsWith("local ");

/**
 * Gives a window the kept sign-ins, and keeps what the person does in it. When this returns, the
 * cookies are there. The storage of each site follows, and a page waits for the storage of its own.
 */
export async function keepSignIns(given: Given, cleanUp: AsyncDisposableStack): Promise<void> {
  const { context, file, path, tell } = given;
  const browser = context.browser() as Browser;
  const view = new Map<Scope, Map<string, Kept>>();
  const sites = sitesToRestore(given, view);
  const told = new Set<string>();
  const changed = { quick: new Set<Scope>(), databases: new Set<Scope>() };
  const quickTurns = turnsOf(async () => {
    await saveAll(changed.quick);
    if (file.isChangedByOthers() || sites.wereRestored()) {
      await withoutFailing(takeChangesOfOthers);
    }
  });
  // Why: reading a database takes many times longer than all the rest, which would wait for it.
  const databaseTurns = turnsOf(() => saveAll(changed.databases));

  async function withoutFailing(work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      if (browser.isConnected()) {
        tellOnce(`Sign-ins are not kept at the moment (${codeOf(error)}): ${path}`);
      }
    }
  }
  function tellOnce(problem: string): void {
    if (!told.has(problem)) {
      told.add(problem);
      tell(problem);
    }
  }

  await restoreCookies(given, view);
  await sites.begin(() => quickTurns.ask(own.settleMilliseconds));
  const pages = watchStorage(context, (scope) => {
    const isQuick = !isOfSite(scope) || isLocal(scope);
    (isQuick ? changed.quick : changed.databases).add(scope);
    (isQuick ? quickTurns : databaseTurns).ask(own.settleMilliseconds);
  });
  const watcher = watch(dirname(path), (_event, name) => {
    if (name === basename(path)) {
      quickTurns.ask(ofOthers.settleMilliseconds);
    }
  }).on("error", () => undefined);
  watcher.unref();
  cleanUp.defer(async () => {
    watcher.close();
    await Promise.all([quickTurns.end(), databaseTurns.end()]);
    file.close();
  });

  async function read(scope: Scope): Promise<Entries | undefined> {
    if (!isOfSite(scope)) {
      return entriesOfCookies(await cookiesOfSites(context));
    }
    const site = siteIn(scope);
    if (isLocal(scope)) {
      return pages.localStorageAt(site);
    }
    const databases = await readDatabases(browser, site);
    return databases && entriesOfDatabases(databases);
  }

  async function saveAll(changedOnes: Set<Scope>): Promise<void> {
    const scopes = [...changedOnes];
    changedOnes.clear();
    await Promise.all(
      scopes.map((scope) =>
        withoutFailing(async () => {
          try {
            await save(scope);
          } catch (error) {
            changedOnes.add(scope);
            throw error;
          }
        }),
      ),
    );
  }

  async function save(scope: Scope): Promise<void> {
    const now = await read(scope);
    const changes = changesIn(scope, view.get(scope), now);
    if (changes.length > 0) {
      remember(changes, file.save(changes));
    }
  }

  function remember(changes: readonly Change[], stamp?: string): void {
    for (const { scope, name, value, stamp: known } of changes) {
      const entries = view.get(scope) ?? new Map<string, Kept>();
      view.set(scope, entries);
      if (value === undefined) {
        entries.delete(name);
      } else {
        entries.set(name, { value, stamp: stamp ?? known ?? "" });
      }
    }
  }

  function changesOfOthers(): Change[] {
    const now = file.places().filter(({ scope }) => isShared(scope));
    const there = new Set(now.map(({ scope, name }) => JSON.stringify([scope, name])));
    const gone = [...view]
      .filter(([scope]) => isShared(scope))
      .flatMap(([scope, entries]) => [...entries.keys()].map((name) => ({ scope, name })))
      .filter(({ scope, name }) => !there.has(JSON.stringify([scope, name])));
    const others = now.filter(
      ({ scope, name, stamp }) => view.get(scope)?.get(name)?.stamp !== stamp,
    );
    return [...gone, ...others.map((place: Place) => ({ ...place, ...file.readOne(place) }))];
  }

  // Why: a database that a page has open cannot be changed under it.
  const isShared = (scope: Scope): boolean =>
    !isOfSite(scope) || (isLocal(scope) && !sites.isWaiting(siteIn(scope)));

  async function takeChangesOfOthers(): Promise<void> {
    const changes = changesOfOthers();
    const cookies = changes.filter(({ scope }) => !isOfSite(scope));
    if (cookies.length > 0) {
      await giveCookies(
        cookies.map((change) => cookieNow(change, view)),
        context,
      );
      remember(cookies);
    }
    const byScope = Map.groupBy(changes, ({ scope }) => scope);
    for (const [scope, all] of byScope) {
      if (isOfSite(scope)) {
        await changeLocalStorage(browser, siteIn(scope), all);
        remember(all);
      }
    }
  }
}

// Why: Playwright removes one cookie by removing all of them for a moment. One that ended just goes.
function cookieNow({ scope, name, value }: Change, view: ReadonlyMap<Scope, Map<string, Kept>>) {
  return value === undefined
    ? {
        ...cookieOf(view.get(scope)?.get(name)?.value ?? "{}"),
        expires: longAgo,
      }
    : cookieOf(value);
}

function changesIn(
  scope: Scope,
  before: ReadonlyMap<string, Kept> = new Map(),
  now: Entries | undefined,
): Change[] {
  if (!now) {
    return [];
  }
  const gone = [...before.keys()].filter((name) => !now.has(name));
  const different = [...now].filter(([name, value]) => before.get(name)?.value !== value);
  return [
    ...gone.map((name) => ({ scope, name })),
    ...different.map(([name, value]) => ({
      scope,
      name,
      value,
      stamp: before.get(name)?.stamp,
    })),
  ];
}

const cookiesOfSites = async (context: BrowserContext): Promise<Cookie[]> =>
  (await context.cookies()).filter(({ domain }) => !isThisComputer(domain));

// Why: one cookie that the browser refuses would hold back all others.
async function giveCookies(cookies: readonly Cookie[], context: BrowserContext): Promise<number> {
  try {
    await context.addCookies(cookies);
    return 0;
  } catch {
    const tries = await Promise.allSettled(cookies.map((one) => context.addCookies([one])));
    return tries.filter(({ status }) => status === "rejected").length;
  }
}

async function restoreCookies(
  { context, file, tell }: Given,
  view: Map<Scope, Map<string, Kept>>,
): Promise<void> {
  const kept = file.read("cookies");
  const now = Date.now() / millisecondsPerSecond;
  const isOver = ({ value }: Kept): boolean => {
    const { expires } = cookieOf(value);
    return expires > 0 && expires < now;
  };
  const over = [...kept].filter(([, one]) => isOver(one));
  if (over.length > 0) {
    file.save(over.map(([name]) => ({ scope: "cookies", name })));
  }
  const cookies = [...kept.values()]
    .filter((one) => !isOver(one))
    .map(({ value }) => cookieOf(value));
  const refused = await giveCookies(cookies, context);
  if (refused > 0) {
    tell(`The browser refused ${refused} of ${cookies.length} kept cookies.`);
  }
  const there = entriesOfCookies(await cookiesOfSites(context));
  const entries = [...there].flatMap(([name, value]) => {
    const stamp = kept.get(name)?.stamp;
    return stamp ? [[name, { value, stamp }] as const] : [];
  });
  view.set("cookies", new Map(entries));
}

function sitesToRestore({ context, file, tell }: Given, view: Map<Scope, Map<string, Kept>>) {
  const browser = context.browser() as Browser;
  const waiting = new Set(
    file
      .places()
      .map(({ scope }) => scope)
      .filter(isOfSite)
      .map(siteIn),
  );
  const running = new Map<string, Promise<void>>();
  const sessions: CDPSession[] = [];
  let isDone = false;

  async function restore(site: string): Promise<void> {
    const local: Scope = `local ${site}`;
    const databases: Scope = `databases ${site}`;
    const [localEntries, databaseEntries] = [file.read(local), file.read(databases)];
    const localStorage = localStorageOf(valuesOf(localEntries));
    const indexedDB = databasesOf(valuesOf(databaseEntries));
    try {
      await restoreSite(browser, { origin: site, localStorage, indexedDB });
      view.set(databases, databaseEntries).set(local, localEntries);
    } catch {
      if (browser.isConnected()) {
        tell(
          "What one site had stored could not be given to the browser. The person may have to sign in there again.",
        );
      }
    }
  }

  async function restoreOnce(site: string): Promise<void> {
    if (!waiting.has(site)) {
      return;
    }
    const work = running.get(site) ?? restore(site).finally(() => waiting.delete(site));
    running.set(site, work);
    await work;
  }

  const isAtWaitingSite = ({ origin }: URL): boolean => waiting.has(origin);
  async function holdBack(route: Route): Promise<void> {
    if (route.request().isNavigationRequest()) {
      await restoreOnce(new URL(route.request().url()).origin);
    }
    // Why: a page can close while it waits.
    await route.fallback().catch(() => undefined);
  }

  // Why: a route of Playwright never hears of the address that a server sends a page on to.
  async function holdBackRedirects(page: Page): Promise<void> {
    const session = await context.newCDPSession(page);
    sessions.push(session);
    session.on("Fetch.requestPaused", async ({ requestId, request }) => {
      await restoreOnce(new URL(request.url).origin);
      await session.send("Fetch.continueRequest", { requestId }).catch(() => undefined);
    });
    await session.send("Fetch.enable", { patterns: [{ resourceType: "Document" }] });
  }
  const holdBackIn = (page: Page): Promise<void> =>
    // Why: a page can close at any moment.
    holdBackRedirects(page).catch(() => undefined);

  async function restoreAll(): Promise<void> {
    const queue = [...waiting].values();
    const worker = async (): Promise<void> => {
      for (const site of queue) {
        await restoreOnce(site);
      }
    };
    await Promise.all(Array.from({ length: sitesAtOnce }, worker));
    context.off("page", holdBackIn);
    await context.unroute(isAtWaitingSite, holdBack);
    await Promise.all(sessions.map((session) => session.detach().catch(() => undefined)));
  }

  return {
    isWaiting: (site: string): boolean => waiting.has(site),
    wereRestored(): boolean {
      const wasDone = isDone;
      isDone = false;
      return wasDone;
    },
    async begin(done: () => void): Promise<void> {
      if (waiting.size === 0) {
        return;
      }
      await context.route(isAtWaitingSite, holdBack);
      context.on("page", holdBackIn);
      await Promise.all(context.pages().map(holdBackIn));
      void restoreAll()
        // Why: the window can close at any moment.
        .catch(() => undefined)
        .then(() => {
          isDone = true;
          done();
        });
    },
  };
}

const valuesOf = (entries: ReadonlyMap<string, Kept>): Entries =>
  new Map([...entries].map(([name, { value }]) => [name, value]));

// Why: a page can store something all the time. A short burst, such as a sign-in, is saved at once,
// and whoever goes on and on gets a tenth of the time.
function turnsOf(work: () => Promise<void>) {
  let timer: NodeJS.Timeout | undefined;
  let dueAt = Number.POSITIVE_INFINITY;
  let savedUp = savedUpMilliseconds;
  let countedAt = Date.now();
  let isEnded = false;
  let running: Promise<void> | undefined;

  function countSavedUp(): number {
    const now = Date.now();
    savedUp = Math.min(savedUpMilliseconds, savedUp + (now - countedAt) * shareOfTime);
    countedAt = now;
    return savedUp;
  }

  async function take(): Promise<void> {
    const startedAt = Date.now();
    dueAt = Number.POSITIVE_INFINITY;
    await work();
    countSavedUp();
    savedUp -= Date.now() - startedAt;
    running = undefined;
    const next = dueAt;
    dueAt = Number.POSITIVE_INFINITY;
    if (next < Number.POSITIVE_INFINITY) {
      ask(next - Date.now());
    }
  }

  function ask(within: number): void {
    const rest = Math.max(0, -countSavedUp() / shareOfTime);
    const due = Date.now() + Math.max(0, within, rest);
    if (isEnded || due >= dueAt) {
      return;
    }
    dueAt = due;
    if (!running) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        running = take();
      }, due - Date.now());
      timer.unref();
    }
  }

  return {
    ask,
    async end(): Promise<void> {
      isEnded = true;
      clearTimeout(timer);
      const last = Promise.resolve(running).then(work);
      await Promise.race([last, pause(lastTurnMilliseconds, undefined, { ref: false })]);
    },
  };
}
