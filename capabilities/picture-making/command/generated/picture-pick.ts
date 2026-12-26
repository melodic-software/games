// @generated from capabilities/picture-making/contract/picture-pick.schema.json by npm run generate

/**
 * What one person chose from one round, and what to keep from each choice.
 */
export interface PicturePick {
  format: "picture-pick";
  version: 1;
  /**
   * Name of the round.
   */
  round: string;
  /**
   * Kind of picture, from its brief.
   */
  kind: string;
  /**
   * A role, such as owner, friend or test. Never a name.
   */
  by: string;
  /**
   * The pictures worth using, the best one first. Empty when nothing was good enough.
   */
  picked: {
    maker: string;
    /**
     * The picture itself.
     */
    file: string;
    /**
     * What works in it. May be empty.
     */
    keep: string;
  }[];
  /**
   * Makers whose picture was shown and not picked, once for each picture.
   */
  passedOver: string[];
  /**
   * Why a picture was passed over, when the person said so.
   */
  disliked?: {
    maker: string;
    /**
     * The picture itself. Older picks do not say it.
     */
    file?: string;
    why: string;
  }[];
  /**
   * Anything about the round as a whole.
   */
  remark?: string;
}
