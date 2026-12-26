// @generated from capabilities/picture-making/contract/picture-ranking-1.schema.json by npm run generate

/**
 * The best one first. With nothing refused, the last of several fell into place by itself, so nobody said that it is good enough.
 */
type Ranked = {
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
type Refused = {
  maker: string;
  /**
   * The picture itself.
   */
  file: string;
}[];

/**
 * How rankings were kept at first. They count as before, and nobody writes them any more.
 */
export interface PictureRankingOne {
  format: "picture-ranking";
  version: 1;
  /**
   * Name of the round.
   */
  round: string;
  /**
   * Kind of picture, from the round's brief.
   */
  style: string;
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
  ranked: Ranked;
  refused: Refused;
}
