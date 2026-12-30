export interface TileGrid {
  readonly columns: number;
  readonly rows: number;
  readonly cellsPerSheet: number;
}
export interface ContactSheetOptions {
  readonly tile?: string;
  readonly canvasWidth?: number;
  readonly canvasHeight?: number;
  readonly cellPadding?: number;
  readonly background?: string;
  readonly labelColor?: string;
  readonly pointSize?: number;
}
export interface ContactSheetPage {
  readonly pageIndex: number;
  readonly outputPath: string;
  readonly framePaths: readonly string[];
  readonly frameCount: number;
}
export interface ContactSheetPlan {
  readonly tile: string;
  readonly geometry: string;
  readonly background: string;
  readonly labelColor: string;
  readonly pointSize: number;
  readonly totalFrames: number;
  readonly pages: readonly ContactSheetPage[];
}

const TILE_RE = /^([1-9][0-9]*)x([1-9][0-9]*)$/;

export function parseTileGrid(tile: string): TileGrid {
  const match = TILE_RE.exec(tile);
  if (!match?.[1] || !match[2]) {
    throw new Error(`Invalid contact sheet tile "${tile}" (expected <cols>x<rows>, e.g. 4x4)`);
  }
  const [columns, rows] = [Number.parseInt(match[1], 10), Number.parseInt(match[2], 10)];
  return { columns, rows, cellsPerSheet: columns * rows };
}

export function planContactSheets(
  framePaths: readonly string[],
  outputPath: string,
  options: ContactSheetOptions = {},
): ContactSheetPlan {
  const tile = options.tile ?? "4x4";
  const grid = parseTileGrid(tile);
  const cellW = Math.max(1, Math.floor((options.canvasWidth ?? 1280) / grid.columns));
  const cellH = Math.max(1, Math.floor((options.canvasHeight ?? 720) / grid.rows));
  const pad = options.cellPadding ?? 4;
  const base = {
    tile,
    geometry: `${cellW}x${cellH}+${pad}+${pad}`,
    background: options.background ?? "#1a1a1a",
    labelColor: options.labelColor ?? "white",
    pointSize: options.pointSize ?? 10,
    totalFrames: framePaths.length,
  };
  if (framePaths.length === 0) {
    return { ...base, pages: [] };
  }
  const pageCount = Math.ceil(framePaths.length / grid.cellsPerSheet);
  const slash = Math.max(outputPath.lastIndexOf("/"), outputPath.lastIndexOf("\\"));
  const dot = outputPath.lastIndexOf(".");
  const [stem, ext] =
    dot <= slash ? [outputPath, ""] : [outputPath.slice(0, dot), outputPath.slice(dot)];
  const pages: ContactSheetPage[] = Array.from({ length: pageCount }, (_, pageIndex) => {
    const slice = framePaths.slice(
      pageIndex * grid.cellsPerSheet,
      (pageIndex + 1) * grid.cellsPerSheet,
    );
    return {
      pageIndex,
      outputPath: pageCount === 1 ? outputPath : `${stem}-${pageIndex}${ext}`,
      framePaths: slice,
      frameCount: slice.length,
    };
  });
  return { ...base, pages };
}

export const buildMontageArgs = (
  page: ContactSheetPage,
  plan: ContactSheetPlan,
): readonly string[] => [
  "montage",
  ...page.framePaths,
  "-tile",
  plan.tile,
  "-geometry",
  plan.geometry,
  "-background",
  plan.background,
  "-fill",
  plan.labelColor,
  "-pointsize",
  String(plan.pointSize),
  "-label",
  "%f",
  page.outputPath,
];
