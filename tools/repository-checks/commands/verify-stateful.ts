import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { stripTypeScriptTypes } from "node:module";
import os from "node:os";
import path from "node:path";
import process from "node:process";

import { browserLaunchOptions, createIsolatedProfileDir } from "../checks/browser-isolation.ts";

const CI_PLAYWRIGHT_IMAGE =
  process.env.STATEFUL_VERIFY_IMAGE ||
  "ghcr.io/melodic-software/ci-playwright@sha256:e05fe7403907a5449be66166abb6a9d825796d0d7c0f15f29eb97e9d9a5a7e42";

const STARTER_RELATIVE_DIR = path.join(
  "tools",
  "repository-checks",
  "create-game",
  "templates",
  "browser",
);
const DESKTOP_VIEWPORT = Object.freeze({ width: 1280, height: 720 });
const MOBILE_VIEWPORT = Object.freeze({ width: 390, height: 844 });
const EXPECTED_CANVAS_WIDTH = 800;
const EXPECTED_CANVAS_HEIGHT = 600;
const MIN_DISTINCT_CANVAS_COLORS = 2;
const CHROME_START_TIMEOUT_MS = 15_000;
const PAGE_LOAD_TIMEOUT_MS = 3_000;
const BROWSER_CHECK_LIMIT_MS = 60_000;

const MIME_BY_EXT: Readonly<Record<string, string>> = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".ts": "application/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
});

export interface CheckSummary {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

interface CdpMessage {
  readonly id?: number;
  readonly method?: string;
  readonly params?: Record<string, unknown>;
  readonly result?: Record<string, unknown>;
  readonly error?: { readonly message?: string };
}

interface CanvasMetrics {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly distinctColors: number;
  readonly outputText: string;
  readonly docOverflow: number;
  readonly frameSignature: string;
  readonly pointerLockGuarded: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function withinLimit<Result>(work: Promise<Result>, milliseconds: number): Promise<Result> {
  const { promise: late, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    reject(new Error(`The browser check was not done after ${milliseconds / 1_000} seconds.`));
  }, milliseconds);
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveContainedAsset(rootReal: string, urlPathname: string): string | null {
  const cleanPath = urlPathname === "/" ? "index.html" : urlPathname.replace(/^\/+/u, "");
  if (cleanPath.includes("\0") || cleanPath.includes("\\")) {
    return null;
  }
  const candidate = path.resolve(rootReal, cleanPath);
  const rel = path.relative(rootReal, candidate);
  if (rel.startsWith("..") || path.isAbsolute(rel) || !fs.existsSync(candidate)) {
    return null;
  }
  const realCandidate = fs.realpathSync(candidate);
  const realRel = path.relative(rootReal, realCandidate);
  if (realRel.startsWith("..") || path.isAbsolute(realRel)) {
    return null;
  }
  return fs.statSync(realCandidate).isFile() ? realCandidate : null;
}

export async function startStarterServer(starterDir: string): Promise<{
  readonly baseUrl: string;
  readonly close: () => Promise<void>;
}> {
  const rootReal = fs.realpathSync(starterDir);
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    if (pathname === "/favicon.ico") {
      res.writeHead(204);
      res.end();
      return;
    }
    const assetPath = resolveContainedAsset(rootReal, pathname);
    if (!assetPath) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }
    const ext = path.extname(assetPath).toLowerCase();
    const contentType = MIME_BY_EXT[ext] ?? "application/octet-stream";
    const raw = fs.readFileSync(assetPath);
    const body = ext === ".ts" ? stripTypeScriptTypes(raw.toString("utf8")) : raw;
    res.writeHead(200, {
      "content-type": contentType,
      "cache-control": "no-cache",
      "x-content-type-options": "nosniff",
    });
    res.end(body);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolve();
    });
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Starter server did not bind to a TCP port");
  }
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}

export async function verifyHttpContracts(baseUrl: string): Promise<CheckSummary[]> {
  const checks: CheckSummary[] = [];
  for (const [name, route, expectedType] of [
    ["http-starter-index", "/", "text/html"],
    ["http-starter-main", "/main.ts", "application/javascript"],
    ["http-starter-svg", "/art/light.svg", "image/svg+xml"],
  ] as const) {
    const res = await fetch(`${baseUrl}${route}`);
    const contentType = res.headers.get("content-type") ?? "";
    const nosniff = res.headers.get("x-content-type-options") ?? "";
    checks.push({
      name,
      ok: res.status === 200 && contentType.includes(expectedType) && nosniff === "nosniff",
      detail: `status=${res.status} type=${contentType}`,
    });
  }
  return checks;
}

function findChromeInRoot(root: string): string | null {
  if (!fs.existsSync(root)) {
    return null;
  }
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith("chromium")) {
      continue;
    }
    for (const rel of [
      "chrome-linux64/chrome",
      "chrome-linux/chrome",
      "chrome-linux64/headless_shell",
      "chrome-linux/headless_shell",
    ]) {
      const candidate = path.join(root, entry.name, rel);
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

function resolveChromiumBinary(): string | null {
  if (process.env.CHROME_BIN && fs.existsSync(process.env.CHROME_BIN)) {
    return process.env.CHROME_BIN;
  }
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    "/ms-playwright",
    path.join(os.homedir(), ".cache", "ms-playwright"),
    "/opt/playwright-browsers",
  ].filter((value): value is string => Boolean(value));
  for (const root of roots) {
    const found = findChromeInRoot(root);
    if (found) {
      return found;
    }
  }
  return null;
}

function resolveCommandPath(name: string): string | null {
  const probe = spawnSync("which", [name], { encoding: "utf8" });
  if (probe.status !== 0) {
    return null;
  }
  const resolved = probe.stdout.trim();
  return resolved.length > 0 ? resolved : null;
}

function delegateToContainer(dockerBin: string, evidenceDir: string): number {
  fs.mkdirSync(evidenceDir, { recursive: true });
  const userArgs: string[] = [];
  if (
    typeof process.getuid === "function" &&
    typeof process.getgid === "function" &&
    process.getuid() !== 0
  ) {
    userArgs.push("--user", `${process.getuid()}:${process.getgid()}`);
  }
  const res = spawnSync(
    dockerBin,
    [
      "run",
      "--rm",
      "--init",
      "--ipc=host",
      ...userArgs,
      "-e",
      "HOME=/tmp",
      "-e",
      "STATEFUL_VERIFY_IN_CONTAINER=1",
      "-e",
      "STATEFUL_VERIFY_EVIDENCE_DIR=/evidence",
      "-e",
      `STATEFUL_VERIFY_MODE=${process.env.STATEFUL_VERIFY_MODE ?? "web"}`,
      "-v",
      `${process.cwd()}:/work:ro`,
      "-v",
      `${evidenceDir}:/evidence`,
      "-w",
      "/work",
      CI_PLAYWRIGHT_IMAGE,
      "node",
      "/work/tools/repository-checks/commands/verify-stateful.ts",
    ],
    { stdio: "inherit" },
  );
  return res.status ?? 1;
}

class CdpSession {
  readonly #ws: WebSocket;
  readonly #pending = new Map<
    number,
    {
      readonly resolve: (value: Record<string, unknown>) => void;
      readonly reject: (error: Error) => void;
    }
  >();
  readonly #listeners = new Map<string, Array<(params: Record<string, unknown>) => void>>();
  #nextId = 1;

  constructor(ws: WebSocket) {
    this.#ws = ws;
    ws.addEventListener("message", (event) => {
      this.#handleMessage(String(event.data));
    });
    ws.addEventListener("close", () => {
      this.#rejectPending("CDP WebSocket closed unexpectedly");
    });
    ws.addEventListener("error", () => {
      this.#rejectPending("CDP WebSocket error");
    });
  }

  #rejectPending(reason: string): void {
    const error = new Error(reason);
    for (const entry of this.#pending.values()) {
      entry.reject(error);
    }
    this.#pending.clear();
  }

  #handleMessage(raw: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    if (!isPlainRecord(parsed)) {
      return;
    }
    const msg = parsed as CdpMessage;
    if (typeof msg.id === "number") {
      const entry = this.#pending.get(msg.id);
      if (!entry) {
        return;
      }
      this.#pending.delete(msg.id);
      if (msg.error) {
        entry.reject(new Error(msg.error.message ?? "CDP error"));
      } else {
        entry.resolve(msg.result ?? {});
      }
      return;
    }
    if (typeof msg.method === "string") {
      for (const handler of this.#listeners.get(msg.method) ?? []) {
        handler(msg.params ?? {});
      }
    }
  }

  on(method: string, handler: (params: Record<string, unknown>) => void): () => void {
    const list = this.#listeners.get(method) ?? [];
    list.push(handler);
    this.#listeners.set(method, list);
    return () => {
      const current = this.#listeners.get(method);
      if (!current) {
        return;
      }
      const idx = current.indexOf(handler);
      if (idx >= 0) {
        current.splice(idx, 1);
      }
    };
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const id = this.#nextId;
    this.#nextId += 1;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate<T>(expression: string): Promise<T> {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (isPlainRecord(res.exceptionDetails)) {
      throw new Error(`Page evaluate exception: ${String(res.exceptionDetails.text ?? "unknown")}`);
    }
    const remote = isPlainRecord(res.result) ? res.result : {};
    return remote.value as T;
  }

  async setViewport(viewport: { readonly width: number; readonly height: number }): Promise<void> {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: 1,
      mobile: viewport.width < 600,
    });
  }

  async navigate(url: string): Promise<void> {
    let settled = false;
    let unsub = () => {};
    const loaded = new Promise<void>((resolve) => {
      unsub = this.on("Page.loadEventFired", () => {
        if (!settled) {
          settled = true;
          unsub();
          resolve();
        }
      });
    });
    await this.send("Page.navigate", { url });
    await Promise.race([loaded, sleep(PAGE_LOAD_TIMEOUT_MS)]);
    unsub();
    await sleep(250);
  }

  async screenshot(outFile: string): Promise<void> {
    const res = await this.send("Page.captureScreenshot", { format: "png" });
    const data = typeof res.data === "string" ? res.data : "";
    fs.writeFileSync(outFile, Buffer.from(data, "base64"));
  }

  close(): void {
    this.#ws.close();
  }
}

function terminateChild(proc: ChildProcess | null): void {
  if (!proc) {
    return;
  }
  proc.stdout?.destroy();
  proc.stderr?.destroy();
  if (proc.exitCode !== null || proc.killed) {
    return;
  }
  if (process.platform !== "win32" && typeof proc.pid === "number") {
    try {
      process.kill(-proc.pid, "SIGKILL");
      return;
    } catch {
      void 0;
    }
  }
  try {
    proc.kill("SIGKILL");
  } catch {
    void 0;
  }
}

async function reapChild(proc: ChildProcess | null, timeoutMs = 1_000): Promise<void> {
  if (!proc) {
    return;
  }
  const alreadyExited = proc.exitCode !== null || proc.signalCode !== null;
  if (alreadyExited) {
    proc.stdout?.destroy();
    proc.stderr?.destroy();
    return;
  }
  const exited = new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    timer.unref();
    proc.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
  terminateChild(proc);
  await exited;
}

function removeProfileSafely(profile: {
  readonly dir: string;
  readonly cleanup: () => void;
}): void {
  try {
    fs.rmSync(profile.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  } catch {
    try {
      profile.cleanup();
    } catch {
      void 0;
    }
  }
}

async function waitForDebugPort(proc: ChildProcess): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    let stderrBuf = "";
    const timer = setTimeout(() => {
      terminateChild(proc);
      reject(new Error(`Timed out waiting for Chromium DevTools port: ${stderrBuf}`));
    }, CHROME_START_TIMEOUT_MS);
    proc.once("error", (error) => {
      clearTimeout(timer);
      reject(new Error(`Failed to spawn Chromium: ${error.message}`));
    });
    proc.stderr?.on("data", (chunk: Buffer) => {
      stderrBuf += chunk.toString("utf8");
      const match = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//u.exec(stderrBuf);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    proc.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chromium exited early (${String(code)}): ${stderrBuf}`));
    });
  });
}

async function connectPageSession(debugPort: number, initScript: string): Promise<CdpSession> {
  const listRes = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
  const targets = JSON.parse(await listRes.text()) as unknown;
  const pageTarget = Array.isArray(targets)
    ? targets.find(
        (entry): entry is { readonly webSocketDebuggerUrl: string } =>
          isPlainRecord(entry) &&
          entry.type === "page" &&
          typeof entry.webSocketDebuggerUrl === "string",
      )
    : undefined;
  if (!pageTarget) {
    throw new Error("No Chromium page target available via DevTools");
  }
  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener("open", () => resolve(), { once: true });
    ws.addEventListener("error", () => reject(new Error("CDP WebSocket open failed")), {
      once: true,
    });
  });
  const cdp = new CdpSession(ws);
  await Promise.all([
    cdp.send("Page.enable"),
    cdp.send("Runtime.enable"),
    cdp.send("Log.enable"),
    cdp.send("Network.enable"),
  ]);
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: initScript });
  return cdp;
}

async function measureStarterCanvas(
  cdp: CdpSession,
  viewportWidth: number,
): Promise<CanvasMetrics> {
  return cdp.evaluate<CanvasMetrics>(`(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const canvas = document.querySelector("canvas");
    const output = document.querySelector("output");
    const docOverflow = Math.max(
      0,
      document.documentElement.scrollWidth - ${viewportWidth},
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    const pointerLockGuarded =
      typeof Element !== "undefined" &&
      String(Element.prototype.requestPointerLock).includes("Promise.resolve");
    if (!(canvas instanceof HTMLCanvasElement)) {
      return {
        canvasWidth: 0,
        canvasHeight: 0,
        distinctColors: 0,
        outputText: "",
        docOverflow,
        frameSignature: "",
        pointerLockGuarded,
      };
    }
    const ctx = canvas.getContext("2d");
    const colors = new Set();
    let checksum = 0;
    if (ctx) {
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < data.length; i += 64) {
        const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
        colors.add(key);
        checksum = (checksum * 31 + key) >>> 0;
      }
    }
    return {
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      distinctColors: colors.size,
      outputText: (output?.textContent ?? "").trim(),
      docOverflow,
      frameSignature: String(checksum),
      pointerLockGuarded,
    };
  })()`);
}

export async function runBrowserVerification(params: {
  readonly baseUrl: string;
  readonly chromeBin: string;
  readonly evidenceDir: string;
  readonly limitMilliseconds?: number;
}): Promise<CheckSummary[]> {
  const profile = createIsolatedProfileDir();
  const launch = browserLaunchOptions(profile.dir, [
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--disable-background-networking",
    "--remote-debugging-port=0",
    `--window-size=${DESKTOP_VIEWPORT.width},${DESKTOP_VIEWPORT.height}`,
  ]);
  let proc: ChildProcess | null = null;
  let cdp: CdpSession | null = null;
  let cleanedUp = false;
  let signalHandling = false;
  const cleanupSync = (): void => {
    if (cleanedUp) {
      return;
    }
    cleanedUp = true;
    try {
      cdp?.close();
    } catch {
      void 0;
    }
    terminateChild(proc);
    removeProfileSafely(profile);
  };
  const cleanupAsync = async (): Promise<void> => {
    if (cleanedUp) {
      return;
    }
    cleanedUp = true;
    try {
      cdp?.close();
    } catch {
      void 0;
    }
    await reapChild(proc);
    removeProfileSafely(profile);
  };
  const terminationSignals: readonly NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];
  const handleSignal = (signal: NodeJS.Signals): void => {
    if (signalHandling) {
      return;
    }
    signalHandling = true;
    const exitCode = signal === "SIGINT" ? 130 : signal === "SIGTERM" ? 143 : 129;
    void cleanupAsync().finally(() => {
      process.exit(exitCode);
    });
  };
  for (const signal of terminationSignals) {
    process.once(signal, handleSignal);
  }
  process.once("exit", cleanupSync);
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const networkErrors: string[] = [];
  const checkStarter = async (): Promise<CheckSummary[]> => {
    proc = spawn(params.chromeBin, [...launch.args, "about:blank"], {
      stdio: ["ignore", "pipe", "pipe"],
      detached: process.platform !== "win32",
    });
    const debugPort = await waitForDebugPort(proc);
    cdp = await connectPageSession(debugPort, launch.initScript);
    cdp.on("Runtime.exceptionThrown", (event) => {
      const details = isPlainRecord(event.exceptionDetails) ? event.exceptionDetails : {};
      pageErrors.push(String(details.text ?? "Runtime exception"));
    });
    cdp.on("Runtime.consoleAPICalled", (event) => {
      if (event.type === "error") {
        consoleErrors.push("console.error");
      }
    });
    cdp.on("Log.entryAdded", (event) => {
      const entry = isPlainRecord(event.entry) ? event.entry : {};
      if (entry.level === "error") {
        consoleErrors.push(String(entry.text ?? "browser log error"));
      }
    });
    cdp.on("Network.responseReceived", (event) => {
      const response = isPlainRecord(event.response) ? event.response : {};
      const status = typeof response.status === "number" ? response.status : 0;
      if (status >= 400) {
        networkErrors.push(`${status} ${String(response.url ?? "")}`);
      }
    });
    cdp.on("Network.loadingFailed", (event) => {
      if (typeof event.canceled === "boolean" && event.canceled) {
        return;
      }
      networkErrors.push(String(event.errorText ?? "loading failed"));
    });

    await cdp.setViewport(DESKTOP_VIEWPORT);
    await cdp.navigate(`${params.baseUrl}/`);
    const beforeSteer = await measureStarterCanvas(cdp, DESKTOP_VIEWPORT.width);
    await cdp.screenshot(path.join(params.evidenceDir, "starter-desktop-1280.png"));

    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "ArrowRight",
      code: "ArrowRight",
    });
    await sleep(300);
    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "ArrowRight",
      code: "ArrowRight",
    });
    await sleep(100);
    const afterSteer = await measureStarterCanvas(cdp, DESKTOP_VIEWPORT.width);

    await cdp.setViewport(MOBILE_VIEWPORT);
    await cdp.navigate(`${params.baseUrl}/`);
    const mobile = await measureStarterCanvas(cdp, MOBILE_VIEWPORT.width);
    await cdp.screenshot(path.join(params.evidenceDir, "starter-mobile-390.png"));

    return [
      {
        name: "browser-starter-desktop-render",
        ok:
          beforeSteer.canvasWidth === EXPECTED_CANVAS_WIDTH &&
          beforeSteer.canvasHeight === EXPECTED_CANVAS_HEIGHT &&
          beforeSteer.distinctColors >= MIN_DISTINCT_CANVAS_COLORS &&
          beforeSteer.outputText !== "" &&
          beforeSteer.docOverflow === 0 &&
          beforeSteer.pointerLockGuarded,
        detail: `canvas=${beforeSteer.canvasWidth}x${beforeSteer.canvasHeight} colors=${beforeSteer.distinctColors} output=${beforeSteer.outputText} overflow=${beforeSteer.docOverflow} pointerLockGuarded=${beforeSteer.pointerLockGuarded}`,
      },
      {
        name: "browser-starter-steering-loop",
        ok: afterSteer.frameSignature !== beforeSteer.frameSignature,
        detail: `before=${beforeSteer.frameSignature} after=${afterSteer.frameSignature}`,
      },
      {
        name: "browser-starter-mobile-layout",
        ok: mobile.docOverflow === 0 && mobile.distinctColors >= MIN_DISTINCT_CANVAS_COLORS,
        detail: `colors=${mobile.distinctColors} overflow=${mobile.docOverflow}`,
      },
      {
        name: "browser-runtime-clean",
        ok: pageErrors.length === 0 && consoleErrors.length === 0 && networkErrors.length === 0,
        detail: `pageErrors=${pageErrors.length} consoleErrors=${consoleErrors.length} networkErrors=${networkErrors.length}`,
      },
    ];
  };
  try {
    return await withinLimit(checkStarter(), params.limitMilliseconds ?? BROWSER_CHECK_LIMIT_MS);
  } finally {
    for (const signal of terminationSignals) {
      process.off(signal, handleSignal);
    }
    process.off("exit", cleanupSync);
    await cleanupAsync();
  }
}

async function main(): Promise<void> {
  const evidenceDir = process.env.STATEFUL_VERIFY_EVIDENCE_DIR
    ? path.resolve(process.env.STATEFUL_VERIFY_EVIDENCE_DIR)
    : fs.mkdtempSync(path.join(os.tmpdir(), "games-stateful-verification-"));
  const chromeBin = resolveChromiumBinary();
  if (!chromeBin && process.env.STATEFUL_VERIFY_IN_CONTAINER !== "1") {
    const dockerBin = resolveCommandPath("docker");
    if (dockerBin) {
      process.exit(delegateToContainer(dockerBin, evidenceDir));
    }
    process.stderr.write("No Chromium binary or Docker runtime found for stateful verification.\n");
    process.exit(1);
  }
  if (!chromeBin) {
    process.stderr.write("No Chromium binary found inside verification container.\n");
    process.exit(1);
  }

  fs.mkdirSync(evidenceDir, { recursive: true });
  const starterDir = path.resolve(process.cwd(), STARTER_RELATIVE_DIR);
  const server = await startStarterServer(starterDir);
  try {
    const httpChecks = await verifyHttpContracts(server.baseUrl);
    const browserChecks = await runBrowserVerification({
      baseUrl: server.baseUrl,
      chromeBin,
      evidenceDir,
    });
    const checks = [...httpChecks, ...browserChecks];
    const failed = checks.filter((check) => !check.ok);
    fs.writeFileSync(
      path.join(evidenceDir, "summary.json"),
      `${JSON.stringify({ ok: failed.length === 0, checks }, null, 2)}\n`,
      "utf8",
    );
    for (const check of checks) {
      process.stdout.write(`${check.ok ? "PASS" : "FAIL"} ${check.name}: ${check.detail}\n`);
    }
    process.stdout.write(`EVIDENCE ${evidenceDir}\n`);
    if (failed.length > 0) {
      process.exit(1);
    }
  } finally {
    await server.close();
  }
}

if (import.meta.main) {
  await main();
}
