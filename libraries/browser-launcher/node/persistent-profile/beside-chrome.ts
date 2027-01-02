import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, statSync, watch } from "node:fs";
import { createServer } from "node:http";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import { openAudit, type Write } from "./who-writes.ts";

const batch = "batch of extension hashes";
const rule = [
  "PRIMARY: Windows records each write and each delete in the folder of the ordinary profile (User Data, Default) and in its registry key (PreferenceMACs, Default), with the process.",
  "One of them by a process of our tests, or of the browser that they start, means: we are the cause. None, while writes of the ordinary Chrome are recorded in each round beside our tests, means: we are not.",
  "A process belongs to our tests when it, or one above it, is the program that runs them, or when its own user data folder is one of the tests. A write by a process of neither side is named, and the question stays open until it is explained.",
  "Everywhere else in the watched places our tests may write in one place only: the registry key PreferenceMACs, Toolbox, which bears the name of their own profile. Any other place, above all a file in User Data, is a finding.",
  "Control: a process of our tree plants a file, a value and a delete. All three must be recorded as ours on every machine, or the run is void.",
  "SECONDARY, description only: which names change in (a) an ordinary Chrome alone and (b) the same Chrome beside our tests. Hashes of all extensions that were there after the warm-up count as one kind when they change together.",
  "A round in which the tests fail is a finding of its own, and its output is kept.",
];
const order = process.argv[2] ?? "abbaab";
const settleMs = 20_000;
const roundMs = 150_000;
const chrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const chromeFolder = join(process.env["LOCALAPPDATA"] ?? "", "Google", "Chrome", "User Data");
const profile = join(chromeFolder, "Default");
const registry = "HKCU\\Software\\Google\\Chrome\\PreferenceMACs\\Default";
const say = (words: string): void =>
  void process.stdout.write(`${new Date().toISOString()} ${words}\n`);
const withoutNumbers = (name: string): string =>
  name.replaceAll(/[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{12,}|\d+/gi, "#");

function tryRun(program: string, given: readonly string[]): string {
  try {
    return execFileSync(program, given, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
}
function readChecksums(): Map<string, string> {
  const all = new Map<string, string>();
  let key = "";
  for (const line of tryRun("reg.exe", ["query", registry, "/s"]).split(/\r?\n/)) {
    const [, name, value] = /^ {4}(.*?) {4}REG_\w+ {4}(.*)$/.exec(line) ?? [];
    if (name) {
      all.set(`registry ${key} ${name}`, value ?? "");
    } else if (line.startsWith("HKEY")) {
      key = line.split("\\Default")[1] ?? "";
    }
  }
  return all;
}
function flatten(value: unknown, path: string, into: Map<string, string>): void {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    for (const [name, inner] of Object.entries(value)) {
      flatten(inner, `${path}.${name}`, into);
    }
  } else {
    into.set(path, JSON.stringify(value));
  }
}
function readSettings(file: string): Map<string, string> | undefined {
  const all = new Map<string, string>();
  try {
    flatten(JSON.parse(readFileSync(join(profile, file), "utf8")), file, all);
    return all;
  } catch {
    return undefined;
  }
}

function openRecord() {
  const changed = new Set<string>();
  const states = new Map<string, Map<string, string>>();
  function compare(name: string, now: Map<string, string> | undefined): void {
    const before = states.get(name);
    if (!now) {
      return;
    }
    states.set(name, now);
    for (const key of before ? new Set([...before.keys(), ...now.keys()]) : []) {
      if (before?.get(key) !== now.get(key)) {
        changed.add(withoutNumbers(key));
      }
    }
  }
  const look = (): void => {
    compare("registry", readChecksums());
    compare("Preferences", readSettings("Preferences"));
    compare("Secure Preferences", readSettings("Secure Preferences"));
  };
  look();
  const watcher = watch(profile, { recursive: true }, (_, file) => {
    if (file) {
      changed.add(`file ${withoutNumbers(file)}`);
    }
  });
  const timer = setInterval(look, 1000);
  return {
    async end(): Promise<string[]> {
      clearInterval(timer);
      await pause(500);
      look();
      watcher.close();
      return [...changed].toSorted((one, other) => one.localeCompare(other));
    },
  };
}

const isOpen = (): boolean =>
  tryRun("tasklist.exe", ["/FI", "IMAGENAME eq chrome.exe", "/NH"]).includes("chrome.exe");
async function closeChrome(): Promise<string> {
  const deadline = Date.now() + 30_000;
  while (isOpen() && Date.now() < deadline) {
    tryRun("taskkill.exe", ["/IM", "chrome.exe"]);
    await pause(1000);
  }
  if (!isOpen()) {
    return "closed";
  }
  tryRun("taskkill.exe", ["/F", "/IM", "chrome.exe"]);
  await pause(2000);
  return "killed";
}

const page = createServer((_, response) => {
  response.setHeader("content-type", "text/html");
  response.setHeader("set-cookie", `visit=${Date.now()}; Max-Age=86400`);
  response.end(
    "<title>An ordinary page</title><script>localStorage.visit=Date.now();setTimeout(()=>location.reload(),10000)</script>",
  );
});
await once(page.listen(0, "127.0.0.1"), "listening");
const address = page.address();
const openChrome = (): void => {
  const port = address !== null && typeof address === "object" ? address.port : 0;
  spawn(chrome, [`http://127.0.0.1:${port}/`], { detached: true, stdio: "ignore" }).unref();
};

const hashOf = "Secure Preferences.protection.macs.extensions.settings_encrypted_hash.";
const readExtensions = (): string[] =>
  [...(readSettings("Secure Preferences")?.keys() ?? [])]
    .filter((name) => name.startsWith(hashOf))
    .map(withoutNumbers);
function withBatchAsOne(changed: readonly string[], extensions: readonly string[]): string[] {
  const isWhole = extensions.length > 0 && extensions.every((one) => changed.includes(one));
  return isWhole ? [batch, ...changed.filter((one) => !extensions.includes(one))] : [...changed];
}

const isOfProfile = ({ place }: Write): boolean =>
  /\\User Data\\Default(\\|$)|\\PreferenceMACs\\Default(\\| |$)/i.test(place);
const coarseOf = (place: string): string =>
  /(?:User Data|PreferenceMACs)(?:\\[^\\|]+)?/i.exec(place)?.[0].trim() ?? place;
function countBy(all: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const one of all) {
    counts[one] = (counts[one] ?? 0) + 1;
  }
  return counts;
}

async function runSignInTests(started: (process: number) => void): Promise<string> {
  const tests = spawn(
    process.execPath,
    ["--test", "--test-timeout=900000", "node/persistent-profile/persistent-profile.test.ts"],
    {
      env: { ...process.env, PERSISTENT_BROWSER: "windows-chrome" },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  started(tests.pid ?? 0);
  const output: Buffer[] = [];
  tests.stdout.on("data", (part: Buffer) => output.push(part));
  const begin = Date.now();
  const [code] = await once(tests, "close");
  const words = `code ${code}, ${Date.now() - begin} ms`;
  for (const line of Buffer.concat(output).toString("utf8").split("\n")) {
    if (line.includes("STAYED {")) {
      say(line.trim());
    }
  }
  if (code !== 0) {
    say(`OUTPUT OF THE TESTS\n${Buffer.concat(output).toString("utf8")}`);
  }
  return `${code === 0 ? "passed" : "failed"}: ${words}`;
}

type Audit = ReturnType<typeof openAudit>;
function tellWrites(when: string, writes: readonly Write[]): void {
  const own = writes.filter(isOfProfile);
  const others = own.filter(({ writer }) => writer !== "person");
  say(`WRITES ${when} ${JSON.stringify(countBy(own.map(({ writer }) => writer)))}`);
  const places = writes.map(({ writer, place }) => `${writer} ${coarseOf(place)}`);
  say(`PLACES ${when} ${JSON.stringify(countBy(places))}`);
  for (const line of Object.keys(countBy(others.map((one) => JSON.stringify(one)))).slice(0, 40)) {
    say(`WRITER ${when} ${line}`);
  }
}
async function runRound(arm: string, extensions: readonly string[], audit: Audit): Promise<void> {
  openChrome();
  await pause(settleMs);
  const record = openRecord();
  const [tests] = await Promise.all([
    arm === "b" ? runSignInTests(audit.isOurs) : "none",
    pause(roundMs),
  ]);
  const ending = await closeChrome();
  const changed = withBatchAsOne(await record.end(), extensions);
  say(`ROUND ${JSON.stringify({ arm, tests, ending, changed })}`);
  tellWrites(`in round ${arm}`, audit.read());
}
const plants = `
const { execFileSync } = require("node:child_process");
const { unlinkSync, writeFileSync } = require("node:fs");
const [folder, key] = process.argv.slice(1);
setTimeout(() => {
  writeFileSync(folder + "\\\\planted", "planted");
  execFileSync("reg.exe", ["add", key, "/v", "planted", "/d", "planted", "/f"]);
  unlinkSync(folder + "\\\\planted");
}, 1000);`;
async function runControl(audit: Audit): Promise<void> {
  const planting = spawn(process.execPath, ["--eval", plants, profile, registry], {
    stdio: "inherit",
  });
  audit.isOurs(planting.pid ?? 0);
  await once(planting, "close");
  await pause(3000);
  const writes = audit.read().filter(({ place }) => place.includes("planted"));
  const own = writes.filter(({ writer }) => writer === "ours");
  const files = own.filter(({ place }) => place.endsWith("Default\\planted")).length;
  const values = own.filter(({ place }) => place.endsWith("| planted")).length;
  const isFound = files >= 2 && values >= 1 && own.length === writes.length;
  say(`CONTROL ${isFound ? "found" : "NOT FOUND"} ${JSON.stringify(writes)}`);
  process.exitCode = isFound ? 0 : 1;
}
async function compareArms(): Promise<void> {
  for (const line of rule) {
    say(`RULE ${line}`);
  }
  say(`ORDER ${order}`);
  for (const warmUpMs of [180_000, 60_000]) {
    openChrome();
    await pause(warmUpMs);
    const size = statSync(join(profile, "Preferences")).size;
    say(`WARM-UP ${await closeChrome()}, Preferences ${size}`);
  }
  const extensions = readExtensions();
  say(`CHECKSUMS ${readChecksums().size}`);
  say(`EXTENSIONS ${JSON.stringify(extensions.map((one) => one.slice(hashOf.length)))}`);
  const audit = openAudit(chromeFolder, "HKCU:\\Software\\Google\\Chrome\\PreferenceMACs");
  for (const arm of order) {
    await runRound(arm, extensions, audit);
  }
  await runControl(audit);
}
async function repeatTests(isBeside: boolean): Promise<void> {
  const end = Date.now() + 35 * 60_000;
  if (isBeside) {
    openChrome();
    await pause(settleMs);
  }
  const results: string[] = [];
  while (Date.now() < end) {
    results.push(await runSignInTests(() => undefined));
    say(`REPEATED ${results.length} ${results.at(-1)}, ordinary Chrome open: ${isOpen()}`);
  }
  const failed = results.filter((one) => one.startsWith("failed")).length;
  say(`FAILED ${failed} of ${results.length}`);
}

async function runFirstRounds(isLoaded: boolean): Promise<void> {
  for (const warmUpMs of [180_000, 60_000]) {
    openChrome();
    await pause(warmUpMs);
    say(`WARM-UP ${await closeChrome()}`);
  }
  const burners = isLoaded
    ? Array.from({ length: Number(process.env["BURNERS"] ?? 2) * availableParallelism() }, () =>
        spawn(process.execPath, ["--eval", "while (true) {}"], { stdio: "ignore" }),
      )
    : [];
  for (const round of [1, 2]) {
    openChrome();
    await pause(settleMs);
    say(`FIRST ROUND ${round} ${await runSignInTests(() => undefined)}, loaded: ${isLoaded}`);
    say(`CLOSED ${await closeChrome()}`);
  }
  for (const burner of burners) {
    burner.kill();
  }
}

const ways: Readonly<Record<string, () => Promise<void>>> = {
  "repeat-beside": () => repeatTests(true),
  "repeat-alone": () => repeatTests(false),
  first: () => runFirstRounds(false),
  "first-loaded": () => runFirstRounds(true),
};
await (ways[order] ?? compareArms)();
page.close();
page.closeAllConnections();
process.exit();
