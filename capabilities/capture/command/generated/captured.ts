// @generated from capabilities/capture/contract/captured.schema.json by npm run generate

/**
 * What was seen on a page in a real browser.
 */
export interface Captured {
  format: "captured";
  version: 1;
  url: string;
  browser: string;
  /**
   * Null when the page was drawn in software.
   */
  graphicsCard: string | null;
  pictures: {
    file: string;
    /**
     * Width x height, such as 1920x1080.
     */
    size: string;
    /**
     * The name that the step gave it. Null for the one picture of a page without picture steps.
     */
    step: string | null;
    /**
     * The name of the variant of the page. Left out when none were asked for.
     */
    variant?: string;
  }[];
  /**
   * From the first step on, over all sizes and variants, for at least two seconds at each. Drawn in software, the sizes run at the same time. Loading and saving pictures do not count. Never shorter than one refresh of the screen. Null when nothing could be measured.
   */
  frameMilliseconds: {
    middle: number;
    /**
     * 99 of 100 frames were at least as fast.
     */
    slowestOnePercent: number;
    slowest: number;
  } | null;
  /**
   * What went wrong on the page. One that only some variants have begins with their names. Empty is good.
   */
  errors: string[];
  /**
   * What limits the pictures and numbers, or could not be cleaned up afterwards.
   */
  warnings: string[];
}
