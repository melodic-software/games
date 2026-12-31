import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DARWIN_PS_ROW,
  filterAndRankProcesses,
  LINUX_PS_ROW,
  parsePsOutput,
  parseWindowsProcessOutput,
} from "./process-parse.ts";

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

const EXPECTED_KEYS = ["cpuPercent", "elapsed", "memoryMb", "name", "pid"];

describe("process-parse Narrow-PBT", () => {
  it("strips path prefixes and emits strictly redacted 5-key rows across POSIX and Windows inputs", () => {
    const rng = mulberry32(0x42a1b3c4);
    const exes = ["node", "python3", "pwsh", "Google Chrome", "dotnet"];
    const posixDirs = ["/usr/bin/", "/opt/app/bin/", "/Applications/App.app/Contents/MacOS/"];
    const winDirs = ["C:\\Program Files\\App\\", "X:\\tools\\bin\\"];

    for (let trial = 0; trial < 100; trial += 1) {
      const pid = 1 + Math.floor(rng() * 65_000);
      const exe = pick(rng, exes);
      const cpu = Math.round(rng() * 1000) / 10;
      const rss = Math.floor(rng() * 2_000_000);
      const elapsed = `0${trial % 9}:12:34`;

      const linuxLine = `${pid} ${pick(rng, posixDirs)}${exe} ${cpu} ${rss} ${elapsed}`;
      const darwinLine = `${pid} ${cpu} ${rss} ${elapsed} ${pick(rng, posixDirs)}${exe}`;
      const winJson = JSON.stringify([
        {
          pid,
          name: `${pick(rng, winDirs)}${exe}`,
          cpuPercent: cpu,
          memoryMb: Math.round(rss / 1024),
          elapsed,
          argv: ["--secret", "should-never-appear"],
          env: { TOKEN: "redacted" },
        },
      ]);

      for (const rows of [
        parsePsOutput(linuxLine, LINUX_PS_ROW),
        parsePsOutput(darwinLine, DARWIN_PS_ROW),
        parseWindowsProcessOutput(winJson),
      ]) {
        assert.equal(rows.length, 1);
        const [row] = rows;
        assert.ok(row !== undefined);
        assert.deepEqual(
          Object.keys(row).sort((a, b) => a.localeCompare(b)),
          EXPECTED_KEYS,
        );
        assert.equal(row.name, exe);
        assert.equal(row.name.includes("/"), false);
        assert.equal(row.name.includes("\\"), false);
      }
    }
  });

  it("always clamps limit to [1, 100] and preserves sort ordering", () => {
    const rng = mulberry32(0x77771111);
    const rows = Array.from({ length: 140 }, (_, i) => ({
      pid: i + 1,
      name: i % 3 === 0 ? `node-${i}` : `worker-${i}`,
      cpuPercent: Math.round(rng() * 1000) / 10,
      memoryMb: Math.round(rng() * 4096 * 10) / 10,
      elapsed: "00:05:00",
    }));

    for (const limit of [-5, 0, 1, 17, 100, 250, 999]) {
      const sortBy = limit % 2 === 0 ? "memory" : "cpu";
      const out = filterAndRankProcesses(rows, { sortBy, limit });
      const expectedLen = Math.max(1, Math.min(100, limit));
      assert.equal(out.length, expectedLen);
      for (let i = 1; i < out.length; i += 1) {
        const prev = out[i - 1];
        const curr = out[i];
        assert.ok(prev !== undefined && curr !== undefined);
        if (sortBy === "memory") {
          assert.ok(prev.memoryMb >= curr.memoryMb);
        } else {
          assert.ok(prev.cpuPercent >= curr.cpuPercent);
        }
      }
    }
  });
});
