/** A place in a picture, from 0 to 1 across and down. */
export interface Spot {
  readonly x: number;
  readonly y: number;
}
/** Where everyone looks, and how far in. */
export interface Look extends Spot {
  readonly zoom: number;
  /** Moved by hand, so that an edge of the picture may come to the middle of its window. */
  readonly isOverscrolled?: boolean | undefined;
}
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
/** A way to look at every picture at once, such as its silhouette, or wrapped around a ball. */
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
