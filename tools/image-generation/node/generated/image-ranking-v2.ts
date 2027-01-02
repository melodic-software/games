// @generated from tools/image-generation/schemas/image-ranking-v2.schema.json by npm run generate

/**
 * How rankings were kept before a maker was called a generator. They count as before, and nobody writes them any more.
 */
export interface ImageRankingTwo {
  format: "image-ranking";
  version: 2;
  /**
   * Name of the round.
   */
  round: string;
  /**
   * Kind of picture, from the round's brief.
   */
  kind: string;
  /**
   * A role, such as owner, friend or test. Never a name.
   */
  by: string;
  /**
   * When the last key was pressed, as an ISO 8601 time. Rankings are undone from the newest back.
   */
  at: string;
  /**
   * Only a ranking that is done counts. In the other two, ranked holds what was pressed so far.
   */
  state: "done" | "skipped" | "begun";
  /**
   * The best one first. With nothing refused, the last of several fell into place by itself, so nobody said that it is good enough.
   */
  ranked: {
    maker: string;
    /**
     * The picture itself.
     */
    file: string;
    favorite: boolean;
  }[];
  /**
   * Pictures that are not good enough. They have no order among themselves.
   */
  refused: {
    maker: string;
    /**
     * The picture itself.
     */
    file: string;
  }[];
}
