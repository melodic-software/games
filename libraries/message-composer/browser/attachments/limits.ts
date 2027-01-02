/** What the keys for pictures show in place of the usual. */
export interface PictureSigns {
  /** How pictures come in, such as the keys that paste on the computers of these people. */
  readonly addHow?: string;
  /** A letter on each picture that leaves it out, in place of the drawn cross. */
  readonly leaveOut?: string;
}
/**
 * For a receiver that takes only pictures. Each one is drawn anew, so that nothing goes along that
 * cannot be seen, such as the location data of a photo or the scripts of an SVG. What the browser cannot
 * read is refused.
 */
export interface PictureLimits {
  readonly most: number;
  readonly mostBytes: number;
  /** Longer pictures are made smaller. In pixels. */
  readonly longestSide: number;
}
/** Files stay as they are. A photo also keeps what the camera wrote into it, such as its location data. */
export interface FileLimits {
  readonly most?: number;
  readonly mostBytes?: number;
}
