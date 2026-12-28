// @generated from tools/image-generation/schemas/multi-view-attempts.schema.json by npm run generate

/**
 * One attempt for each view that was asked for, in that order.
 */
export interface MultiViewAttempts {
  format: "multi-view-attempts";
  version: 1;
  tries: MultiViewAttempt[];
}
/**
 * What a maker was asked for one view, and what came of it. Saved beside the picture.
 */
interface MultiViewAttempt {
  format: "multi-view-attempt";
  version: 1;
  subject: string;
  view: string;
  maker: string;
  /**
   * Left out when the maker chose itself.
   */
  model?: string;
  /**
   * Width to height, such as 3:2.
   */
  shape: string;
  /**
   * With every name filled in.
   */
  words: string;
  /**
   * What the maker was given to look at, in this order.
   */
  pictures: {
    name: string;
    file: string;
    /**
     * Of the file, before it was mirrored.
     */
    sha256: string;
    mirrored: boolean;
  }[];
  /**
   * What was wrong with the attempt before.
   */
  because?: string;
  /**
   * When it was asked.
   */
  at: string;
  /**
   * Left out when there is no picture.
   */
  made?: {
    try: number;
    picture: Picture;
    sha256: string;
    /**
     * Percent of the weekly allowance that was left before, when the program says it.
     */
    weekLeft?: number;
  };
  /**
   * Why there is no picture.
   */
  why?: string;
}
interface Picture {
  maker: string;
  file: string;
  /**
   * What the picture was made from, when that can be edited.
   */
  source?: string;
  width: number;
  height: number;
  /**
   * Program, version and kind of account.
   */
  origin: string;
  /**
   * What the terms of the maker say about using it.
   */
  terms: string;
  /**
   * How long it took.
   */
  seconds: number;
}
