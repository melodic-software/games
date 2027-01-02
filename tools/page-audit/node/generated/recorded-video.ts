// @generated from tools/page-audit/schemas/recorded-video.schema.json by npm run generate

/**
 * A video of a page, and what was measured in the saved file.
 */
export interface RecordedVideo {
  format: "recorded-video";
  version: 1;
  url: string;
  browser: string;
  /**
   * Null when the page was drawn in software.
   */
  graphicsCard: string | null;
  /**
   * Null when nothing was saved. The errors say why.
   */
  video: {
    file: string;
    width: number;
    height: number;
    seconds: number;
    /**
     * Frames in the file per second of its length. The browser adds a frame only when the page changes, so a page that stands still has few.
     */
    framesPerSecond: number;
    /**
     * The longest time that one frame stays, also the last one.
     */
    longestGapMilliseconds: number;
    /**
     * The loudest sample, in dBFS. Null without any sound.
     */
    peakDecibels: number | null;
    /**
     * Whether the peak is above -60 dBFS.
     */
    hasSound: boolean;
  } | null;
  /**
   * What the caller asked for and the file does not reach. Empty is good.
   */
  missed: string[];
  /**
   * Page errors, console errors, or why nothing was saved. Empty is good.
   */
  errors: string[];
  /**
   * What could not be cleaned up afterwards.
   */
  warnings: string[];
}
