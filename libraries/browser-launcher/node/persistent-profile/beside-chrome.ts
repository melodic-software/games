import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, statSync, watch, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

const rule = [
  "Arms: (a) an ordinary Chrome alone, (b) the same Chrome with the sign-in tests beside it.",
  "Measured: which files below Default, which values in Preferences and Secure Preferences, and which checksums in the registry change, by name, from 20 s after the start until Chrome has closed. Numbers in names are replaced.",
  "Same page, same length in both arms. The order is changed from job to job. All rounds of all jobs count together.",
  "We are the cause if anything changes in (b) that never changes in (a). Otherwise it is the writing of Chrome itself.",
  "Counter-check: what changes only in (a) shows how much such a difference happens by chance.",
  "Control: a planted file and a planted checksum must be reported, or the job does not count.",
  "A round in which the tests fail or last longer than the time of the round does not count.",
];
const order = process.argv[2] ?? "abbaab";
const settleMs = 20_000;
const roundMs = 150_000;
const chrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const profile = join(process.env["LOCALAPPDATA"] ?? "", "Google", "Chrome", "User Data", "Default");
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

async function runSignInTests(): Promise<string> {
  const tests = spawn(
    process.execPath,
    ["--test", "--test-timeout=240000", "node/persistent-profile/persistent-profile.test.ts"],
    { env: { ...process.env, PERSISTENT_BROWSER: "windows-chrome" }, stdio: "ignore" },
  );
  const started = Date.now();
  const [code] = await once(tests, "close");
  const took = Date.now() - started;
  return code === 0 && took < roundMs ? "passed" : `not valid: code ${code}, ${took} ms`;
}
async function runRound(arm: string): Promise<void> {
  openChrome();
  await pause(settleMs);
  const record = openRecord();
  const [tests] = await Promise.all([arm === "b" ? runSignInTests() : "none", pause(roundMs)]);
  const ending = await closeChrome();
  const changed = await record.end();
  say(`ROUND ${JSON.stringify({ arm, tests, ending, changed })}`);
}
async function runControl(): Promise<void> {
  const record = openRecord();
  await pause(1500);
  writeFileSync(join(profile, "planted"), "planted");
  tryRun("reg.exe", ["add", registry, "/v", "planted", "/d", "planted", "/f"]);
  await pause(2500);
  const changed = await record.end();
  const isFound = ["file planted", "registry  planted"].every((one) => changed.includes(one));
  say(`CONTROL ${isFound ? "found" : "NOT FOUND"} ${JSON.stringify(changed)}`);
  process.exitCode = isFound ? 0 : 1;
}

for (const line of rule) {
  say(`RULE ${line}`);
}
say(`ORDER ${order}`);
for (const warmUpMs of [180_000, 60_000]) {
  openChrome();
  await pause(warmUpMs);
  say(`WARM-UP ${await closeChrome()}, Preferences ${statSync(join(profile, "Preferences")).size}`);
}
say(`CHECKSUMS ${readChecksums().size}`);
for (const arm of order) {
  await runRound(arm);
}
await runControl();
page.close();
