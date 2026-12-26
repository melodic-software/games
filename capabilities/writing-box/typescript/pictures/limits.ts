export interface PictureLimits {
  readonly most: number;
  readonly mostBytes: number;
  /** Longer pictures are made smaller. In pixels. */
  readonly longestSide: number;
}
