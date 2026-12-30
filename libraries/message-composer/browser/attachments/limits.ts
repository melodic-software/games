/** What the keys for pictures show in place of the usual. */
export interface PictureSigns {
  /** How pictures come in, such as the keys that paste on the computers of these people. */
  readonly addHow?: string;
  /** A letter on each picture that leaves it out, in place of the drawn cross. */
  readonly leaveOut?: string;
}
/** Only pictures. Each is drawn anew, so that it fits. */
export interface PictureLimits {
  readonly most: number;
  readonly mostBytes: number;
  /** Longer pictures are made smaller. In pixels. */
  readonly longestSide: number;
}
/** Files of every kind. They stay as they are. */
export interface FileLimits {
  readonly most: number;
  readonly mostBytes: number;
}
