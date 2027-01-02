import { spawn } from "node:child_process";
import { once } from "node:events";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";

import type { FeedbackRequest } from "./generated/feedback-request.ts";

const command = fileURLToPath(import.meta.resolve("@melodic-software/screen-feedback/command.ts"));

async function run(words: readonly string[], input = ""): Promise<void> {
  const program = spawn(process.execPath, [command, ...words], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  program.stdin.end(input);
  const [said, [exitCode]] = await Promise.all([text(program.stdout), once(program, "close")]);
  if (exitCode !== 0) {
    throw new Error(JSON.parse(said).refused);
  }
}
const isKnown = (id: string): Promise<boolean> =>
  run(["comments", id]).then(
    () => true,
    () => false,
  );

export const openInWindow = (address: string): Promise<void> => run(["open", address]);

/** Asks once: answers that a person has begun are not asked for again. */
export async function ask(address: string, request: FeedbackRequest): Promise<void> {
  if (!(await isKnown(request.id))) {
    await run(["request", "-", "--page", address], JSON.stringify(request));
  }
}
