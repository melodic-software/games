import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { constants } from "node:http2";
import { stripTypeScriptTypes } from "node:module";
import os from "node:os";
import path from "node:path";
import process from "node:process";

import { findNewestChromium } from "@melodic-software/browser-launcher";
import { Failure } from "@melodic-software/browser-launcher/command-error.ts";

import type { CheckSummary } from "../starter-page.ts";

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
const MIME_BY_EXT: Readonly<Record<string, string>> = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".ts": "application/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
});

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
      res.writeHead(constants.HTTP_STATUS_NO_CONTENT);
      res.end();
      return;
    }
    const assetPath = resolveContainedAsset(rootReal, pathname);
    if (!assetPath) {
      res.writeHead(constants.HTTP_STATUS_NOT_FOUND, {
        "content-type": "text/plain; charset=utf-8",
      });
      res.end("Not Found");
      return;
    }
    const ext = path.extname(assetPath).toLowerCase();
    const contentType = MIME_BY_EXT[ext] ?? "application/octet-stream";
    const raw = fs.readFileSync(assetPath);
    const body = ext === ".ts" ? stripTypeScriptTypes(raw.toString("utf8")) : raw;
    res.writeHead(constants.HTTP_STATUS_OK, {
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
      ok:
        res.status === constants.HTTP_STATUS_OK &&
        contentType.includes(expectedType) &&
        nosniff === "nosniff",
      detail: `status=${res.status} type=${contentType}`,
    });
  }
  return checks;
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

async function main(): Promise<void> {
  const evidenceDir = process.env.STATEFUL_VERIFY_EVIDENCE_DIR
    ? path.resolve(process.env.STATEFUL_VERIFY_EVIDENCE_DIR)
    : fs.mkdtempSync(path.join(os.tmpdir(), "games-stateful-verification-"));
  const hasChromium = findNewestChromium() !== undefined;
  if (!hasChromium && process.env.STATEFUL_VERIFY_IN_CONTAINER !== "1") {
    const dockerBin = resolveCommandPath("docker");
    if (dockerBin) {
      process.exit(delegateToContainer(dockerBin, evidenceDir));
    }
    process.stderr.write("No Chromium binary or Docker runtime found for stateful verification.\n");
    process.exit(1);
  }
  if (!hasChromium) {
    process.stderr.write("No Chromium binary found inside verification container.\n");
    process.exit(1);
  }

  fs.mkdirSync(evidenceDir, { recursive: true });
  const starterDir = path.resolve(process.cwd(), STARTER_RELATIVE_DIR);
  const server = await startStarterServer(starterDir);
  try {
    const httpChecks = await verifyHttpContracts(server.baseUrl);
    // Why: Node 22 of the runner on GitHub cannot parse "await using", and only starts the container.
    const { checkStarterPage } = await import("../starter-page.ts");
    const browserChecks = await checkStarterPage({ baseUrl: server.baseUrl, evidenceDir });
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
  try {
    await main();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = error instanceof Failure ? error.exitCode : 1;
  }
}
