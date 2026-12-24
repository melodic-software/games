import type { Look } from "../looking/looking.ts";

/** A window on the table, and where in it the whole picture is now. All in pixels. */
export interface Framed {
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly top: number;
  readonly wide: number;
  readonly high: number;
  readonly look: Look;
}
/** Something drawn in place of the picture itself. */
export interface Layer {
  readonly node: HTMLElement;
  draw(framed: Framed): void;
}
/** A way to look at every picture at once, such as its outline, or wrapped around a ball. */
export interface Lens {
  readonly id: string;
  readonly words: string;
  /** What this shows, and what to look for. */
  readonly help: string;
  /** A drag turns what is shown, so it is useful without coming closer first. */
  readonly turns?: boolean;
  /** Left out, the picture itself stays. */
  readonly layer?: (image: HTMLImageElement) => Layer | Promise<Layer>;
}
