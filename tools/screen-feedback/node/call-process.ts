import { spawn } from "node:child_process";
import { existsSync, openSync, readFileSync, rmSync } from "node:fs";
import { type IncomingMessage, request as send } from "node:http";
import { join } from "node:path";
import { createInterface } from "node:readline";

import type { Seen } from "../core/contracts.ts";
import type { Store } from "./find-store.ts";
import type { Started } from "./process.ts";
import type { Request } from "./requests.ts";
import type { Response, ResponseLine } from "./responses.ts";

export type Absent = "never started" | "died";

async function readLines(
  incoming: IncomingMessage,
  show: (seen: Seen) => void,
): Promise<Response | Absent> {
  for await (const text of createInterface({ input: incoming })) {
    const line = JSON.parse(text) as ResponseLine;
    if (!("seen" in line)) {
      return line;
    }
    show(line.seen);
  }
  return "died";
}

export async function callProcess(
  { socket }: Store,
  request: Request,
  show: (seen: Seen) => void = () => undefined,
): Promise<Response | Absent> {
  if (!existsSync(socket)) {
    return "never started";
  }
  const call = Promise.withResolvers<Response | Absent>();
  const outgoing = send({ socketPath: socket, method: "POST" }, (incoming) => {
    readLines(incoming, show).then(call.resolve, () => call.resolve("died"));
  });
  outgoing.once("error", ({ code }: NodeJS.ErrnoException) =>
    call.resolve(code === "ENOENT" ? "never started" : "died"),
  );
  outgoing.end(JSON.stringify(request));
  return call.promise;
}

export async function startProcess({ folder, notes }: Store): Promise<Started> {
  rmSync(notes, { force: true });
  const errors = openSync(notes, "a", 0o600);
  const child = spawn(process.execPath, [join(import.meta.dirname, "process.ts"), folder], {
    cwd: folder,
    detached: true,
    stdio: ["ignore", errors, errors, "ipc"],
  });
  const started = Promise.withResolvers<Started>();
  child.once("message", (told) => started.resolve(told as Started));
  child.once("error", started.reject);
  const ended = (): void =>
    started.reject(new Error(`The session did not start: ${readFileSync(notes, "utf8").trim()}`));
  child.once("exit", ended);
  const told = await started.promise;
  child.off("exit", ended);
  child.unref();
  return told;
}
