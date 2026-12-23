// @generated from capabilities/capture/contract/page-steps.schema.json by npm run generate

/**
 * A browser key name, such as Space, ArrowRight, KeyW, a or Control+z.
 */
export type Key = string;
export type Milliseconds = number;
/**
 * Click with the left mouse button.
 *
 * @minItems 2
 * @maxItems 2
 */
export type Place = string | [number, number];
/**
 * A CSS selector, or [across, down] as shares of the picture: [0.5, 0.5] is the middle at every size.
 *
 * @minItems 2
 * @maxItems 2
 */
export type Place1 = string | [number, number];

/**
 * What a person would do on a page, in order. Each step has exactly one action.
 */
export interface PageSteps {
  format: "page-steps";
  version: 1;
  steps: {
    /**
     * Tap a key.
     */
    press?: string;
    /**
     * Keep a key down for a while.
     */
    hold?: {
      key: Key;
      milliseconds: Milliseconds;
    };
    click?: Place;
    /**
     * Press the left mouse button at one place, move, then let go at another.
     */
    drag?: {
      from: Place1;
      to: Place1;
    };
    /**
     * Type text into whatever has focus.
     */
    type?: string;
    /**
     * Do nothing for a while.
     */
    wait?: number;
    /**
     * Wait until something that matches this CSS selector can be seen. Safer than a fixed wait.
     */
    waitFor?: string;
    /**
     * Save a picture under this name: small letters, digits and hyphens. Each name is used once.
     */
    picture?: string;
  }[];
}
