import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseHostInspectConfig } from "./config-schema.ts";

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)] as T;
}

const METACHARS = [";", "|", "&", "$", "`", "<", ">", "\0", "\r", "\n"] as const;
const PREFIXES = ["/srv/repos", "X:\\workspace", "/opt/worktrees"] as const;

function buildBadPath(
  rng: () => number,
  targetOs: "linux" | "darwin" | "windows",
  kind: number,
): string {
  if (kind === 0) {
    const base = targetOs === "windows" ? "X:\\ws" : pick(rng, PREFIXES);
    return `${base}/${pick(rng, METACHARS)}payload`;
  }
  if (kind === 1) {
    return pick(rng, ["~", "~/repos", "~\\repos"]);
  }
  return targetOs === "windows"
    ? pick(rng, ["relative\\repos", "C:relative", "repos"])
    : pick(rng, ["relative/repos", "X:\\windows-abs", "repos"]);
}

describe("config-schema Narrow-PBT", () => {
  it("always rejects paths with shell metacharacters, tildes, or wrong-OS relative forms", () => {
    const rng = mulberry32(0x9e3779b9);

    for (let trial = 0; trial < 120; trial += 1) {
      const targetOs = pick(rng, ["linux", "darwin", "windows"] as const);
      const badPath = buildBadPath(rng, targetOs, trial % 3);
      const field = pick(rng, ["reposRoot", "worktreeRoots"] as const);
      const target = {
        name: `host-${trial}`,
        transport: "local",
        os: targetOs,
        ...(field === "reposRoot" ? { reposRoot: badPath } : { worktreeRoots: [badPath] }),
      };
      assert.throws(
        () => parseHostInspectConfig(JSON.stringify({ targets: [target] }), "linux"),
        `expected rejection for os=${targetOs} path=${JSON.stringify(badPath)}`,
      );
    }
  });

  it("enforces transport/os invariants, sshHost/wslDistro requirements, and case-insensitive uniqueness", () => {
    const rng = mulberry32(0x243f6a88);
    const badHosts = ["-oProxyCommand=id", "host;id", "host name", "host$(id)", ""];
    const badDistros = ["Ubuntu;id", "Distro Name", "bad/distro", ""];

    for (let trial = 0; trial < 80; trial += 1) {
      const okInterop = parseHostInspectConfig(
        JSON.stringify({
          targets: [{ name: `win-${trial}`, transport: "wsl-interop", reposRoot: "X:\\ws" }],
        }),
        "linux",
      );
      assert.equal(okInterop.targets[0]?.os, "windows");

      const wrongInteropOs = pick(rng, ["linux", "darwin"] as const);
      assert.throws(() =>
        parseHostInspectConfig(
          JSON.stringify({
            targets: [
              { name: `bad-interop-${trial}`, transport: "wsl-interop", os: wrongInteropOs },
            ],
          }),
          "linux",
        ),
      );

      const okWslExec = parseHostInspectConfig(
        JSON.stringify({
          targets: [
            {
              name: `wsl-${trial}`,
              transport: "wsl-exec",
              wslDistro: `Ubuntu-26.${trial}`,
              reposRoot: "/srv/repos",
            },
          ],
        }),
        "win32",
      );
      assert.equal(okWslExec.targets[0]?.os, "linux");

      assert.throws(() =>
        parseHostInspectConfig(
          JSON.stringify({
            targets: [
              {
                name: `bad-wsl-${trial}`,
                transport: "wsl-exec",
                wslDistro: pick(rng, badDistros),
              },
            ],
          }),
          "win32",
        ),
      );

      assert.throws(() =>
        parseHostInspectConfig(
          JSON.stringify({
            targets: [
              {
                name: `bad-ssh-${trial}`,
                transport: "ssh",
                sshHost: pick(rng, badHosts),
              },
            ],
          }),
          "linux",
        ),
      );

      const baseName = `HostName${trial}`;
      assert.throws(
        () =>
          parseHostInspectConfig(
            JSON.stringify({
              targets: [
                { name: baseName.toLowerCase(), transport: "local" },
                { name: baseName.toUpperCase(), transport: "local" },
              ],
            }),
            "linux",
          ),
        /duplicate/i,
      );
    }
  });
});
