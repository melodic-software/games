// @generated from capabilities/capture/contract/compared-pictures.schema.json by npm run generate

/**
 * Whether pictures are the same in every dot, with no allowance for small differences.
 */
export interface ComparedPictures {
  format: "compared-pictures";
  version: 1;
  /**
   * True only if every picture is there before and after, and each result is same.
   */
  same: boolean;
  pictures: {
    /**
     * The name of the file, which is the same before and after.
     */
    name: string;
    /**
     * moving: every picture before was another one, so nothing can be said. Hold the page still, or take more. gone: only there before. new: only there after.
     */
    result: "same" | "changed" | "resized" | "moving" | "gone" | "new";
    /**
     * How many dots changed. Null unless the result is changed. With several pictures before, the most similar one counts.
     */
    dots: number | null;
    /**
     * The smallest box around the changed dots, in dots of the picture. Null unless the result is changed.
     */
    place: {
      left: number;
      top: number;
      width: number;
      height: number;
    } | null;
  }[];
}
