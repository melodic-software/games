import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

import { pagesFrom, serveLocally } from "@melodic-software/local-web-server";

import type { Captured } from "../generated/captured.ts";
import { jsonFrom } from "../json-from.ts";
import { type Doors, type Made, MissingHere, type Order } from "./provider.ts";
import { refuseWith, runProgram } from "./run-program.ts";

/** It reads pictures as files, and that has no limit. */
export const looksAt = Number.POSITIVE_INFINITY;
export const terms: Made["terms"] =
  "Anthropic's terms assign its rights in the output to you: https://www.anthropic.com/legal/consumer-terms";

export const originOf = (models: string, how = ""): Made["origin"] =>
  `Claude Code (${models}), drawn as SVG${how}, Claude subscription`;

const longestSide = 1536;

function sizeOf(shape: string): { width: number; height: number } {
  const [across = 1, down = 1] = shape.split(":").map(Number);
  const scale = longestSide / Math.max(across, down);
  return { width: Math.round(across * scale), height: Math.round(down * scale) };
}

export async function refuseWhenPaid(order: Order): Promise<void> {
  const { stdout } = await runProgram("claude", ["auth", "status", "--json"], order);
  if (jsonFrom(stdout)?.["authMethod"] !== "claude.ai") {
    throw new MissingHere(
      "Sign Claude Code in with a Claude subscription, because everything else costs money. Run: claude auth login",
    );
  }
}

export function drawingRules({ shape }: Pick<Order, "shape">): string {
  const { width, height } = sizeOf(shape);
  return `Use viewBox="0 0 ${width} ${height}", width="${width}" and height="${height}". Take care over silhouette, light, depth and surface. Gradients, patterns, masks and filters are fine. Use no script, no outside file and no text element.`;
}

interface Answer {
  readonly words: string;
  readonly svg: string | undefined;
  readonly models: string;
}

/** Asks once. Claude may read the files in the work folder, or gets no tool at all. */
export async function askClaude(
  task: string,
  { order, mayRead }: { readonly order: Order; readonly mayRead: boolean },
): Promise<Answer> {
  const { stdout, stderr } = await runProgram(
    "claude",
    [
      ...["--print", task],
      ...["--output-format", "json"],
      "--safe-mode",
      "--strict-mcp-config",
      "--no-session-persistence",
      ...["--tools", mayRead ? "Read" : ""],
      ...(order.model ? ["--model", order.model] : []),
    ],
    order,
  );
  const { result, modelUsage } = jsonFrom(stdout) ?? {};
  const said = typeof result === "string" ? result : `${stdout}\n${stderr}`;
  const svg = /<svg[\s\S]*<\/svg>/.exec(said)?.[0];
  return {
    svg,
    words: (svg ? said.slice(0, said.indexOf(svg)) : said).replace(/```\w*\s*$/, "").trim(),
    models: Object.keys(modelUsage ?? {}).join(", ") || "model not reported",
  };
}

export async function drawFirst(order: Order): Promise<{ svg: string; models: string }> {
  const { words, references } = order;
  const names = references.map((path) => basename(path)).join(", ");
  const looking = names ? `First look at these pictures, in this order: ${names}.\n` : "";
  const task = `${looking}Draw the picture described below as one SVG file. ${drawingRules(order)} Answer with the SVG source and nothing else.

${words}`;
  const answer = await askClaude(task, { order, mayRead: references.length > 0 });
  return answer.svg ? { svg: answer.svg, models: answer.models } : refuseWith(answer.words);
}

const failWhenBroken = "await document.images[0].decode();\n";
const pageOf = (width: number, height: number): string =>
  `<!doctype html><link rel="icon" href="data:,"><style>body{margin:0}img{display:block}</style><img src="drawing.svg" width="${width}" height="${height}"><script type="module" src="fail-when-broken.js"></script>`;

/** A drawing as everybody sees it. One that does not load is no picture. */
export async function photograph(
  svg: string,
  { order, folder }: { readonly order: Order; readonly folder: string },
  { call }: Doors,
): Promise<string> {
  const { width, height } = sizeOf(order.shape);
  await mkdir(folder);
  await writeFile(join(folder, "drawing.svg"), svg);
  await writeFile(join(folder, "fail-when-broken.js"), failWhenBroken);
  await writeFile(join(folder, "page.html"), pageOf(width, height));
  await using server = await serveLocally({
    port: 0,
    answers: { "GET /": pagesFrom({ folder, start: "page.html" }) },
  });
  const photographOnce = () =>
    call("capture", { url: server.address, folder, size: `${width}x${height}` });
  const { pictures, errors } = (await photographOnce().catch(photographOnce)) as Captured;
  const [picture] = pictures;
  if (errors.length > 0 || !picture) {
    throw new Error(`The drawing could not be photographed. ${errors.join(" ")}`);
  }
  return picture.file;
}
