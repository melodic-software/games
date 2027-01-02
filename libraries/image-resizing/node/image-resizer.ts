import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, open, stat } from "node:fs/promises";
import { extname, join } from "node:path";

export type PictureCopies = ReturnType<typeof openPictureCopies>;
export interface Size {
  readonly width: number;
  readonly height: number;
}
/** A part of a picture, in shares of it: a width of 0.5 is half as wide. */
export interface Piece extends Size {
  readonly left: number;
  readonly top: number;
}
interface Part {
  readonly file: string;
  readonly size: Size;
  readonly piece?: Piece;
}

const whole: Piece = { left: 0, top: 0, width: 1, height: 1 };

/** What copies are made: how wide, and how good. */
export interface CopySettings {
  /** Widths in dots, from narrow to wide. */
  readonly widths?: readonly number[];
  /** From 1 to 100. More keeps more of the picture, and makes larger files. */
  readonly quality?: number;
}

const usualWidths = [160, 240, 320, 480, 640, 960, 1280, 1920, 2560, 3840] as const;
const kinds: Readonly<Record<string, string>> = {
  jpeg: "jpeg",
  jpg: "jpeg",
  png: "png",
  webp: "webp",
};
export const imageMagick = "magick";
const qualityWithoutTraces = 96;
const mostAtOnce = 6;
const withoutHiddenWords = ["+profile", "!icc,*"];
const longestSideOfWebp = 16_383;
const pngWithoutHiddenWords = [
  ...["-define", "png:exclude-chunks=all"],
  ...["-define", "png:include-chunks=tRNS,iCCP,sRGB,gAMA,cHRM"],
];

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

/**
 * Smaller copies and pieces of pictures, made with a good filter when the page asks for them. When a
 * browser shows only a piece of a large picture, it picks single pixels, and every edge is jagged.
 */
export function openPictureCopies(
  folder: string,
  { widths = usualWidths, quality = qualityWithoutTraces }: CopySettings = {},
) {
  const made = new Map<string, Promise<string | undefined>>();
  const waiting: (() => void)[] = [];
  let busy = 0;

  const widthsUpTo = (own: number): readonly number[] => [
    ...widths.filter((width) => width < own),
    own,
  ];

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
  async function make(changes: readonly string[], from: string, kind: "webp" | "png") {
    await mkdir(folder, { recursive: true });
    const to = join(folder, `${randomUUID()}.${kind}`);
    const said = await run([`${kindOf(from)}:-`, ...changes, `${kind}:-`], { from, to });
    return said === undefined ? undefined : to;
  }

  return {
    /** Widths of the copies of a picture that is this wide. Nothing gets sharper by enlarging it. */
    widthsUpTo,

    canMake: async (): Promise<boolean> => (await run(["-version"])) !== undefined,

    sizeOf: (file: string): Promise<Size | undefined> =>
      inTurn(async () => {
        const said = await run(["identify", "-format", "%w %h\n", `${kindOf(file)}:-`], {
          from: file,
        });
        const [width, height] = (said ?? "").split(/\s/).map(Number);
        return width && height ? { width, height } : undefined;
      }),

    async copyOf({ file, size, piece = whole }: Part, width: number): Promise<string | undefined> {
      const found = await stat(file).catch(() => undefined);
      if (!found) {
        return undefined;
      }
      const wide = Math.round(size.width * piece.width);
      const high = Math.round(size.height * piece.height);
      const left = Math.round(size.width * piece.left);
      const top = Math.round(size.height * piece.top);
      const asked = widthsUpTo(wide).find((one) => one >= (width || wide)) ?? wide;
      const cut = `${wide}x${high}+${left}+${top}`;
      const key = [file, found.mtimeMs, found.size, cut, asked].join(" ");
      const shrink = ["-crop", cut, "+repage", "-filter", "Lanczos", "-resize", `${asked}x`];
      const isTooLong = Math.max(asked, Math.ceil((high * asked) / wide)) > longestSideOfWebp;
      const changes = [
        ...shrink,
        ...withoutHiddenWords,
        ...(isTooLong ? pngWithoutHiddenWords : ["-quality", `${quality}`]),
      ];
      const copy = made.get(key) ?? inTurn(() => make(changes, file, isTooLong ? "png" : "webp"));
      made.set(key, copy);
      const forget = (): boolean => made.delete(key);
      copy.then((to) => to ?? forget(), forget);
      return copy;
    },

    async done(): Promise<void> {
      await Promise.allSettled(made.values());
    },
  };
}
