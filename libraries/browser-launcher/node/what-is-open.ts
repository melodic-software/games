import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

setTimeout(() => {
  const processes = execFileSync("ps", ["-eo", "pid,ppid,etimes,args"], { encoding: "utf8" })
    .split("\n")
    .filter((line) => /node|silent|sleep|user-data-dir/.test(line) && !/type=/.test(line))
    .map((line) => line.slice(0, 260));
  const open = `OPEN ${process.pid} ${process.argv.slice(1, 4).join(" ").slice(0, 200)}: ${process.getActiveResourcesInfo().join(" ")}`;
  appendFileSync("/tmp/open.txt", `${[open, ...processes].join("\nPROCESS ")}\n`);
}, 90_000).unref();
