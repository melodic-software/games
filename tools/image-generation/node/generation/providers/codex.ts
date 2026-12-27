import { copyFile, readdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { jsonFrom } from "../../json-from.ts";
import { type Made, MissingHere, type Order, wordsWithShape } from "../provider.ts";
import { refuseWith, runProgram } from "../run-program.ts";

export const name = "codex";
/** `codex exec --image` and its image tool name no limit. */
export const looksAt = Number.POSITIVE_INFINITY;

const task = `Read prompt.txt. Use your built-in image generation tool exactly once, passing the full text of prompt.txt unchanged as the prompt. If pictures are attached, give them to the tool in the same order.
Then stop: do not copy, crop, convert or check the picture. Never use an API key, a paid API or a script that calls an API.
If the built-in tool is missing or refuses, quote its exact message.`;

interface Event {
  readonly type?: string;
  readonly thread_id?: string;
  readonly message?: string;
  readonly error?: { readonly message: string };
  readonly item?: { readonly text?: string };
}

const eventsIn = (stdout: string): Event[] =>
  stdout.split("\n").flatMap((line): Event[] => {
    const event = jsonFrom(line);
    return event ? [event] : [];
  });

const wordsIn = (events: readonly Event[]): string =>
  events
    .flatMap(({ item, error, message }) => item?.text ?? error?.message ?? message ?? [])
    .join("\n");

async function refuseWhenPaid(order: Order): Promise<void> {
  const { stdout, stderr } = await runProgram("codex", ["login", "status"], order);
  if (!`${stdout}${stderr}`.includes("using ChatGPT")) {
    throw new MissingHere(
      "Sign Codex in with ChatGPT, because an API key costs money. Run: codex login",
    );
  }
}

export async function make(order: Order): Promise<Made> {
  const { references, model, workFolder } = order;
  await refuseWhenPaid(order);
  await writeFile(join(workFolder, "prompt.txt"), wordsWithShape(order));
  const version = (await runProgram("codex", ["--version"], order)).stdout.trim();
  const { stdout, stderr } = await runProgram(
    "codex",
    [
      "exec",
      ...references.flatMap((picture) => ["--image", picture]),
      "--json",
      "--ephemeral",
      "--ignore-user-config",
      "--ignore-rules",
      "--skip-git-repo-check",
      ...["--sandbox", "read-only"],
      ...["--effort", "low"],
      ...(model ? ["--model", model] : []),
      task,
    ],
    order,
  );
  const events = eventsIn(stdout);
  const thread = events.find(({ type }) => type === "thread.started")?.thread_id;
  if (!thread) {
    return refuseWith(wordsIn(events) || stderr);
  }
  const home = process.env["CODEX_HOME"] ?? join(homedir(), ".codex");
  const folder = join(home, "generated_images", thread);
  try {
    const [picture, ...more] = await readdir(folder).catch(() => []);
    if (!picture || more.length > 0) {
      return refuseWith(wordsIn(events) || stderr);
    }
    const file = join(workFolder, "picture.png");
    await copyFile(join(folder, picture), file);
    return {
      file,
      origin: `${version}, built-in image tool, ChatGPT subscription`,
      terms:
        "OpenAI's terms say you own the picture, but must not present it as made by a person: https://openai.com/policies/row-terms-of-use/",
    };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
