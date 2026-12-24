import { copyFile, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, join } from "node:path";

import { jsonFrom } from "../json-from.ts";
import { type Made, MissingHere, type Order, OutOfUsage } from "../maker.ts";
import { refuseWith, runProgram } from "../run-program.ts";

export const name = "antigravity";
/** Its generate_image takes at most three ImagePaths. */
export const looksAt = 3;

interface Limits {
  readonly command?: {
    readonly data?: {
      readonly groups?: readonly {
        readonly name: string;
        readonly buckets: readonly {
          readonly name: string;
          readonly remaining_fraction?: unknown;
        }[];
      }[];
    };
  };
}

const isAnyLeft = (fraction: unknown): boolean => typeof fraction === "number" && fraction > 0;

const isPicture = (file: string): boolean => /\.(jpe?g|png|webp)$/i.test(file);

async function refuseWhenPaid(order: Order): Promise<void> {
  const { stdout } = await runProgram("agy", ["usage", "--json"], order);
  const { command }: Limits = jsonFrom(stdout) ?? {};
  const limits = command?.data?.groups?.find((group) => group.name === "Gemini Models")?.buckets;
  if (!limits?.length) {
    throw new MissingHere(
      "Antigravity does not say how much of a subscription is left, so a picture could cost money. Run: agy login",
    );
  }
  const empty = limits.find(({ remaining_fraction }) => !isAnyLeft(remaining_fraction));
  if (empty) {
    throw new OutOfUsage(
      `Antigravity reports nothing left for ${empty.name}, so a picture could cost money.`,
    );
  }
}

export async function make(order: Order): Promise<Made> {
  const { words, shape, references, workFolder } = order;
  await refuseWhenPaid(order);
  const version = (await runProgram("agy", ["--version"], order)).stdout.trim();
  const pictures =
    references.length > 0 ? ` ImagePaths, in this order: ${references.join(", ")}.` : "";
  const task = `Have your image-generator subagent make exactly one image with generate_image.${pictures} Aspect ratio ${shape}. Do not convert, copy or check the result. If it fails, quote the exact error. Prompt, unchanged: ${words}`;
  const { stdout, stderr } = await runProgram(
    "agy",
    ["--print", task, "--output-format", "json", "--no-server"],
    order,
  );
  const conversation = /"conversation_?id":\s*"([0-9a-f-]{36})"/i.exec(stdout)?.[1];
  if (!conversation) {
    return refuseWith(`${stdout}\n${stderr}`);
  }
  const folder = join(homedir(), ".gemini/antigravity-cli/brain", conversation);
  const [picture, ...more] = (await readdir(folder).catch(() => [])).filter(isPicture);
  if (!picture || more.length > 0) {
    return refuseWith(`${more.length + (picture ? 1 : 0)} pictures. ${stdout}\n${stderr}`);
  }
  const file = join(workFolder, `picture${extname(picture)}`);
  await copyFile(join(folder, picture), file);
  return {
    file,
    origin: `Antigravity ${version}, generate_image, Google subscription`,
    terms:
      "Google's terms say it will not claim ownership of what you generate: https://policies.google.com/terms",
  };
}
