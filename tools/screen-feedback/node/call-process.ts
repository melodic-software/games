import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, openSync, readFileSync, rmSync } from "node:fs";
import { type IncomingMessage, request as send } from "node:http";
import { join } from "node:path";
import { json } from "node:stream/consumers";

import type { Store } from "./find-store.ts";
import { isHeld } from "./holders.ts";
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

/** Keeps an open session from ending while no page is open. */
export async function holdSession({ socket }: Store): Promise<Disposable> {
  const holding = send({ socketPath: socket });
  holding.end();
  const [response] = (await once(holding, "response")) as [IncomingMessage];
  if (response.statusCode !== isHeld) {
    holding.destroy();
    throw new Error(
      "The session that is open here was started by another version. Run screen-feedback close, and start this again.",
    );
  }
  response.on("error", () => undefined).resume();
  return { [Symbol.dispose]: () => void holding.destroy() };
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
