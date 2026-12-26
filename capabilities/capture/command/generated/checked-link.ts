// @generated from capabilities/capture/contract/checked-link.schema.json by npm run generate

/**
 * Whether an address can be given to somebody.
 */
export interface CheckedLink {
  format: "checked-link";
  version: 1;
  /**
   * Only there when nothing is broken.
   */
  link?: string;
  browser: string;
  /**
   * The page once it was ready, or when the wait was over. Missing when it could not be opened.
   */
  picture?: string;
  /**
   * Page errors, files that did not come, console errors, or a page that never got ready. Empty is good.
   */
  errors: string[];
  /**
   * What could not be cleaned up afterwards.
   */
  warnings: string[];
}
