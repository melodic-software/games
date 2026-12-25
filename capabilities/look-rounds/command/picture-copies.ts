import { spawn } from "node:child_process";
import { mkdir, open } from "node:fs/promises";
import { extname, join } from "node:path";

import type { Piece } from "./page/round/plan.ts";

export type PictureCopies = ReturnType<typeof openPictureCopies>;
export interface Size {
  readonly width: number;
  readonly height: number;
}
interface Part {
  readonly file: string;
  readonly size: Size;
  readonly piece: Piece;
}

const offered = [160, 240, 320, 480, 640, 960, 1280, 1920, 2560, 3840] as const;
const kinds: Readonly<Record<string, string>> = {
  jpeg: "jpeg",
  jpg: "jpeg",
  png: "png",
  webp: "webp",
};
export const imageMagick = "magick";
const qualityWithoutTraces = "96";
const mostAtOnce = 6;

const kindOf = (file: string): string => kinds[extname(file).slice(1).toLowerCase()] ?? "png";

async function run(
  args: readonly string[],
  { from, to }: { readonly from?: string; readonly to?: string } = {},
): Promise<string | undefined> {
  const input = from ? await open(from) : undefined;
  const output = to ? await open(to, "w") : undefined;
  try {
    const { promise, resolve } = Promise.withResolvers<string | undefined>();
    const child = spawn(imageMagick, args, {
      stdio: [input?.fd ?? "ignore", output?.fd ?? "pipe", "ignore"],
    });
    let said = "";
    child.stdout?.on("data", (piece) => {
      said += piece;
    });
    child.once("error", () => resolve(undefined));
    child.once("close", (code) => resolve(code === 0 ? said : undefined));
    return await promise;
  } finally {
    await input?.close();
    await output?.close();
  }
}

/** Widths of the copies of a picture that is this wide. Nothing gets sharper by enlarging it. */
export const widthsUpTo = (own: number): readonly number[] => [
  ...offered.filter((width) => width < own),
  own,
];

/**
 * Smaller copies and pieces of pictures, made with a good filter when the page asks for them. When a
 * browser shows only a piece of a large picture, it picks single pixels, and every edge is jagged.
 */
export function openPictureCopies(folder: string) {
  const made = new Map<string, Promise<string | undefined>>();
  const waiting: (() => void)[] = [];
  let busy = 0;

  async function inTurn<Done>(work: () => Promise<Done>): Promise<Done> {
    while (busy >= mostAtOnce) {
      await new Promise<void>((go) => waiting.push(go));
    }
    busy += 1;
    try {
      return await work();
    } finally {
      busy -= 1;
      waiting.shift()?.();
    }
  }
  async function make(changes: readonly string[], from: string, name: string) {
    await mkdir(folder, { recursive: true });
    const to = join(folder, name);
    const said = await run([`${kindOf(from)}:-`, ...changes, "webp:-"], { from, to });
    return said === undefined ? undefined : to;
  }

  return {
    canMake: async (): Promise<boolean> => (await run(["-version"])) !== undefined,

    sizeOf: (file: string): Promise<Size | undefined> =>
      inTurn(async () => {
        const said = await run(["identify", "-format", "%w %h\n", `${kindOf(file)}:-`], {
          from: file,
        });
        const [width, height] = (said ?? "").split(/\s/).map(Number);
        return width && height ? { width, height } : undefined;
      }),

    copyOf({ file, size, piece }: Part, width: number) {
      const wide = Math.round(size.width * piece.width);
      const high = Math.round(size.height * piece.height);
      const left = Math.round(size.width * piece.left);
      const top = Math.round(size.height * piece.top);
      const asked = widthsUpTo(wide).find((one) => one >= (width || wide)) ?? wide;
      const cut = `${wide}x${high}+${left}+${top}`;
      const key = `${file} ${cut} ${asked}`;
      const shrink = ["-crop", cut, "+repage", "-filter", "Lanczos", "-resize", `${asked}x`];
      const name = `${made.size}.webp`;
      const copy =
        made.get(key) ??
        inTurn(() => make([...shrink, "-quality", qualityWithoutTraces], file, name));
      made.set(key, copy);
      return copy;
    },

    async done(): Promise<void> {
      await Promise.allSettled(made.values());
    },
  };
}
