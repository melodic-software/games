/** What the keys for pictures show in place of the usual. */
export interface PictureSigns {
  /** How pictures come in, such as the keys that paste on the computers of these people. */
  readonly addHow?: string;
  /** A letter on each picture that leaves it out, in place of the drawn cross. */
  readonly leaveOut?: string;
}
/**
 * For a receiver that takes only pictures. A picture that the browser can read is drawn anew within
 * the limits. Another one goes as it is, with all that the camera wrote into it, such as the place.
 */
export interface PictureLimits {
  readonly most: number;
  readonly mostBytes: number;
  /** Longer pictures are made smaller. In pixels. */
  readonly longestSide: number;
}
/** Files stay as they are. A photo also keeps what the camera wrote into it, such as the place. */
export interface FileLimits {
  readonly most?: number;
  readonly mostBytes?: number;
}
