// @generated from capabilities/picture-making/contract/picture-record.schema.json by npm run generate

/**
 * How often each maker was picked, by kind of picture.
 */
export interface PictureRecord {
  format: "picture-record";
  version: 1;
  /**
   * Whose picks were counted.
   */
  by: string;
  rows: {
    kind: string;
    maker: string;
    shown: number;
    picked: number;
    /**
     * How often it was the best of its round.
     */
    best: number;
    /**
     * What was worth keeping, in the picker's words.
     */
    kept: string[];
    /**
     * What was wrong with it, in the picker's words.
     */
    disliked: string[];
  }[];
}
