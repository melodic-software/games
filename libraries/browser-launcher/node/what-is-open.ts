import { execFileSync } from "node:child_process";

setTimeout(() => {
  const processes = execFileSync("ps", ["-eo", "pid,ppid,etimes,args"], { encoding: "utf8" })
    .split("\n")
    .filter(
      (line) =>
        /hold-window|reach-browser|silent|sleep|user-data-dir/.test(line) && !/type=/.test(line),
    )
    .map((line) => line.slice(0, 220));
  const open = `OPEN ${process.argv[1]} ${process.getActiveResourcesInfo().join(" ")}`;
  process.stderr.write(`${[open, ...processes].join("\nPROCESS ")}\n`);
}, 90_000).unref();
