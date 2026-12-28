import { copyFile, readdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, extname, join } from "node:path";

import { jsonFrom } from "../../json-from.ts";
import { type Made, MissingHere, type Order, OutOfUsage, wordsWithShape } from "../provider.ts";
import { refuseWith, runProgram } from "../run-program.ts";

export const name = "antigravity";
/** Its generate_image takes at most three ImagePaths. */
export const looksAt = 3;

interface Limit {
  readonly name: string;
  readonly remaining_fraction?: unknown;
}
interface Limits {
  readonly command?: {
    readonly data?: {
      readonly groups?: readonly { readonly name: string; readonly buckets: readonly Limit[] }[];
    };
  };
}

const conversations = join(".gemini", "antigravity-cli", "brain");
const cleaningMs = 60_000;
const wholeInPercent = 100;
const helperEnding = ".json";

const leftOf = ({ remaining_fraction }: Limit): number =>
  typeof remaining_fraction === "number" ? remaining_fraction : 0;

const isPicture = (file: string): boolean => /\.(jpe?g|png|webp)$/i.test(file);
const isConversation = (word: string): boolean => /^[0-9a-f]+(-[0-9a-f]+){4}$/i.test(word);

async function refuseWhenPaid(order: Order): Promise<number | undefined> {
  const { stdout } = await runProgram("agy", ["usage", "--json"], order);
  const { command }: Limits = jsonFrom(stdout) ?? {};
  const limits = command?.data?.groups?.find((group) => group.name === "Gemini Models")?.buckets;
  if (!limits?.length) {
    throw new MissingHere(
      "Antigravity does not say how much of a subscription is left, so a picture could cost money. Run: agy login",
    );
  }
  const empty = limits.find((limit) => !(leftOf(limit) > 0));
  if (empty) {
    throw new OutOfUsage(
      `Antigravity reports nothing left for ${empty.name}, so a picture could cost money.`,
    );
  }
  return refuseBelow(
    order.weekMustStay,
    limits.find((limit) => /weekly/i.test(limit.name)),
  );
}

function refuseBelow(mustStay: number, week: Limit | undefined): number | undefined {
  if (!week) {
    if (mustStay > 0) {
      throw new Error(
        `Antigravity does not say how much of the week is left, and ${mustStay}% of it has to stay.`,
      );
    }
    return;
  }
  const left = leftOf(week);
  const percent = Number((left * wholeInPercent).toFixed(1));
  if (left < mustStay / wholeInPercent) {
    throw new OutOfUsage(
      `Antigravity has ${percent}% of the week left, and ${mustStay}% of it has to stay.`,
    );
  }
  return percent;
}

async function forget(conversation: string, order: Order): Promise<void> {
  const home = join(homedir(), conversations);
  const helpers = await readdir(join(home, conversation, ".system_generated", "subagents")).catch(
    () => [],
  );
  const begun = helpers
    .filter((file) => file.endsWith(helperEnding))
    .map((file) => basename(file, helperEnding));
  const all = [conversation, ...begun.filter(isConversation)];
  const signal = AbortSignal.timeout(cleaningMs);
  try {
    await runProgram("agy", ["conversations", "clean", "--yes", ...all], { ...order, signal });
    for (const one of all) {
      await rm(join(home, one), { recursive: true, force: true });
    }
  } catch (error) {
    const why = (error as Error).message;
    console.error(`Antigravity may still have the conversations ${all.join(", ")}. ${why}`);
  }
}

async function takePicture(conversation: string, order: Order, said: string): Promise<string> {
  const folder = join(homedir(), conversations, conversation);
  const [picture, ...more] = (await readdir(folder).catch(() => [])).filter(isPicture);
  if (!picture || more.length > 0) {
    return refuseWith(`${more.length + (picture ? 1 : 0)} pictures. ${said}`);
  }
  const file = join(order.workFolder, `picture${extname(picture)}`);
  await copyFile(join(folder, picture), file);
  return file;
}

export async function make(order: Order): Promise<Made> {
  const { shape, references, model } = order;
  const weekLeft = await refuseWhenPaid(order);
  const version = (await runProgram("agy", ["--version"], order)).stdout.trim();
  const pictures =
    references.length > 0 ? ` ImagePaths, in this order: ${references.join(", ")}.` : "";
  const task = `Have your image-generator subagent make exactly one image with generate_image.${pictures} Aspect ratio ${shape}. Do not convert, copy or check the result. If it fails, quote the exact error. Prompt, unchanged: ${wordsWithShape(order)}`;
  const { stdout, stderr } = await runProgram(
    "agy",
    [
      ...["--print", task],
      ...(model ? ["--model", model] : []),
      ...["--output-format", "json"],
      "--no-server",
    ],
    order,
  );
  const said = `${stdout}\n${stderr}`;
  const conversation = /"conversation_?id":\s*"([^"]*)"/i.exec(stdout)?.[1] ?? "";
  if (!isConversation(conversation)) {
    return refuseWith(said);
  }
  try {
    return {
      file: await takePicture(conversation, order, said),
      origin: `Antigravity ${version}, generate_image, Google subscription`,
      terms:
        "Google's terms say it will not claim ownership of what you generate: https://policies.google.com/terms",
      ...(weekLeft === undefined ? {} : { weekLeft }),
    };
  } finally {
    if (order.forget) {
      await forget(conversation, order);
    }
  }
}
