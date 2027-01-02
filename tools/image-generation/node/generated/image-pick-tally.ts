// @generated from tools/image-generation/schemas/image-pick-tally.schema.json by npm run generate

/**
 * How often each generator was picked, by kind of picture.
 */
export interface ImagePickTally {
  format: "image-pick-tally";
  version: 2;
  /**
   * Whose picks were counted.
   */
  by: string;
  rows: {
    kind: string;
    generator: string;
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
