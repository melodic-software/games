import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";

import { pagesFrom, serveLocally } from "@melodic-software/local-server";

import type { Captured } from "../generated/captured.ts";
import { jsonFrom } from "../json-from.ts";
import { type Doors, type Made, MissingHere, type Order } from "../maker.ts";
import { refuseWith, runProgram } from "../run-program.ts";

export const name = "claude-drawing";
/** It reads them as files, and that has no limit. */
export const looksAt = Number.POSITIVE_INFINITY;

const longestSide = 1536;

function sizeOf(shape: string): { width: number; height: number } {
  const [across = 1, down = 1] = shape.split(":").map(Number);
  const scale = longestSide / Math.max(across, down);
  return { width: Math.round(across * scale), height: Math.round(down * scale) };
}

async function refuseWhenPaid(order: Order): Promise<void> {
  const { stdout } = await runProgram("claude", ["auth", "status", "--json"], order);
  if (jsonFrom(stdout)?.["authMethod"] !== "claude.ai") {
    throw new MissingHere(
      "Sign Claude Code in with a Claude subscription, because everything else costs money. Run: claude auth login",
    );
  }
}

function copyReferences({ references, workFolder }: Order): Promise<string[]> {
  return Promise.all(
    references.map(async (path, index) => {
      const copy = `picture-${index + 1}${extname(path)}`;
      await copyFile(path, join(workFolder, copy));
      return copy;
    }),
  );
}

function taskFor({ words, shape }: Order, copies: readonly string[]): string {
  const { width, height } = sizeOf(shape);
  const looking =
    copies.length > 0 ? `First look at these pictures, in this order: ${copies.join(", ")}.\n` : "";
  return `${looking}Draw the picture described below as one SVG file. Use viewBox="0 0 ${width} ${height}", width="${width}" and height="${height}". Take care over silhouette, light, depth and surface. Gradients, patterns, masks and filters are fine. Use no script, no outside file and no text element. Answer with the SVG source and nothing else.

${words}`;
}

async function draw(order: Order): Promise<{ svg: string; models: string }> {
  const copies = await copyReferences(order);
  const { stdout, stderr } = await runProgram(
    "claude",
    [
      ...["--print", taskFor(order, copies)],
      ...["--output-format", "json"],
      "--safe-mode",
      "--strict-mcp-config",
      "--no-session-persistence",
      ...["--tools", copies.length > 0 ? "Read" : ""],
    ],
    order,
  );
  const { result, modelUsage } = jsonFrom(stdout) ?? {};
  const words = typeof result === "string" ? result : `${stdout}\n${stderr}`;
  const svg = /<svg[\s\S]*<\/svg>/.exec(words)?.[0];
  return svg
    ? { svg, models: Object.keys(modelUsage ?? {}).join(", ") || "model not reported" }
    : refuseWith(words);
}

const failWhenBroken = "await document.images[0].decode();\n";
const pageOf = (width: number, height: number): string =>
  `<!doctype html><link rel="icon" href="data:,"><style>body{margin:0}img{display:block}</style><img src="drawing.svg" width="${width}" height="${height}"><script type="module" src="fail-when-broken.js"></script>`;

async function photograph(svg: string, order: Order, { call }: Doors): Promise<string> {
  const { width, height } = sizeOf(order.shape);
  const folder = join(order.workFolder, "page");
  await mkdir(folder);
  await writeFile(join(folder, "drawing.svg"), svg);
  await writeFile(join(folder, "fail-when-broken.js"), failWhenBroken);
  await writeFile(join(folder, "page.html"), pageOf(width, height));
  await using server = await serveLocally({
    port: 0,
    answers: { "GET /": pagesFrom({ folder, start: "page.html" }) },
  });
  const photographOnce = () =>
    call("capture", { url: server.address, folder: order.workFolder, size: `${width}x${height}` });
  const { pictures, errors } = (await photographOnce().catch(photographOnce)) as Captured;
  const [picture] = pictures;
  if (errors.length > 0 || !picture) {
    throw new Error(`The drawing could not be photographed. ${errors.join(" ")}`);
  }
  return picture.file;
}

export async function make(order: Order, doors: Doors): Promise<Made> {
  await refuseWhenPaid(order);
  const { svg, models } = await draw(order);
  const source = join(order.workFolder, "drawing.svg");
  await writeFile(source, svg);
  return {
    file: await photograph(svg, order, doors),
    source,
    origin: `Claude Code (${models}), drawn as SVG, Claude subscription`,
    terms:
      "Anthropic's terms assign its rights in the output to you: https://www.anthropic.com/legal/consumer-terms",
  };
}
