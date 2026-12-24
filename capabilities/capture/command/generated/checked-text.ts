// @generated from capabilities/capture/contract/checked-text.schema.json by npm run generate

/**
 * Every fault that was measured in the words of a page. Words that are drawn on a canvas are not among them.
 */
export interface CheckedText {
  format: "checked-text";
  version: 1;
  url: string;
  browser: string;
  /**
   * How often the words were checked: picture steps times sizes times variants.
   */
  moments: number;
  /**
   * Empty is good. The same fault at several moments is one entry, and the most frequent comes first.
   */
  faults: {
    /**
     * cut: ends behind an edge. spill: leaves its box, and can still be read. overlap: words over words. covered: something lies over a part of it. lonely-word: a last line of one word. split-word: torn apart between two lines. loose-word: outside of the brackets that a page in en-XA puts around all it takes from its files of words.
     */
    kind: "cut" | "spill" | "overlap" | "covered" | "lonely-word" | "split-word" | "loose-word";
    /**
     * The words. For an overlap, those of both elements, with a slash between them.
     */
    text: string;
    /**
     * The element, and what it stands in, as CSS names them.
     */
    where: string;
    /**
     * The second element of the fault: what covers the words, whose words they lie over, or what they run past. Left out where only one element is part of it.
     */
    other?: string;
    /**
     * The most that it was off. 0 when that is no question of pixels.
     */
    pixels: number;
    /**
     * The picture step, the size and the variants, such as menu 1280x720 letters=largest. Without a picture step, it is called open.
     */
    seen: string[];
  }[];
  /**
   * Of every moment with a fault, named after it. Empty when no folder was given.
   */
  pictures: string[];
  /**
   * Steps that failed and errors of the page. What follows such a step was not checked.
   */
  errors: string[];
  /**
   * What could not be cleaned up afterwards.
   */
  warnings: string[];
}
