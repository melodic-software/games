import { spawn } from "node:child_process";
import { existsSync, openSync, readFileSync, rmSync } from "node:fs";
import { request as send } from "node:http";
import { join } from "node:path";
import { json } from "node:stream/consumers";

import type { Store } from "./find-store.ts";
import type { Started } from "./process.ts";
import type { Request } from "./requests.ts";
import type { Response } from "./responses.ts";

export type Absent = "never started" | "died";

export async function callProcess({ socket }: Store, request: Request): Promise<Response | Absent> {
  if (!existsSync(socket)) {
    return "never started";
  }
  const call = Promise.withResolvers<Response | Absent>();
  const outgoing = send({ socketPath: socket, method: "POST" }, (incoming) => {
    json(incoming).then(
      (response) => call.resolve(response as Response),
      () => call.resolve("died"),
    );
  });
  outgoing.once("error", ({ code }: NodeJS.ErrnoException) =>
    call.resolve(code === "ENOENT" ? "never started" : "died"),
  );
  outgoing.end(JSON.stringify(request));
  return call.promise;
}

const lineOfError = /^(?:Uncaught )?\w*Error(?: \[\w+\])?: (.+)$/m;

const notStarted = (cause: string, notes: string): Error =>
  new Error(
    `The session did not start: ${cause.replace(/[.:]?$/, ".")} The whole error is in "${notes}".`,
  );

export async function startProcess({
  folder,
  notes,
}: Store): Promise<Exclude<Started, { failed: string }>> {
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
  const ended = (): void => {
    const [, cause = "its program ended"] = lineOfError.exec(readFileSync(notes, "utf8")) ?? [];
    started.reject(notStarted(cause, notes));
  };
  child.once("exit", ended);
  const told = await started.promise;
  child.off("exit", ended);
  child.unref();
  if (typeof told === "object") {
    throw notStarted(told.failed, notes);
  }
  return told;
}
