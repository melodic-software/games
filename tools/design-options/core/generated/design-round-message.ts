// @generated from tools/design-options/schemas/design-round-message.schema.json by npm run generate

/**
 * One message between the page of a design round and the running game. In a browser both are windows, and window.postMessage carries it. Any other way that carries JSON will do.
 */
export type DesignRoundMessage = {
  format: "design-round-message";
  version: 1;
  [k: string]: unknown;
} & (Begin | Change | Press | Rest | Loading | Ready | Shown | Key | Escape | Failed);
/**
 * Counts what the page asked for. An answer names the same number, so a late one is not taken for a new one.
 */
type Turn = number;

/**
 * From the page: begin to play this variant, at this moment, with sound. Answer with shown.
 */
export interface Begin {
  format: "design-round-message";
  version: 1;
  says: "begin";
  variant: Variant;
  startsAt?: string;
  /**
   * The id of the moment whose picture the person looked at. A game that can begin there does so.
   */
  moment?: string;
  turn: Turn;
  /**
   * Keys that belong to the page now, as KeyboardEvent.key names them. The game hands them over with key, and does nothing else with them. Digits that somebody types into a field stay there.
   */
  keys: string[];
}
/**
 * The variant of the option, exactly as the round file has it.
 */
interface Variant {
  [k: string]: unknown;
}
/**
 * From the page: go on where you are, but as this variant. Answer with shown.
 */
export interface Change {
  format: "design-round-message";
  version: 1;
  says: "change";
  variant: Variant;
  turn: Turn;
}
/**
 * From the page: do one of the commands that the round file names.
 */
export interface Press {
  format: "design-round-message";
  version: 1;
  says: "press";
  command: string;
}
/**
 * From the page: nobody sees you now. Stay loaded, make no sound, and draw as little as you can.
 */
export interface Rest {
  format: "design-round-message";
  version: 1;
  says: "rest";
}
/**
 * From the game: how far it is, when it takes longer than a second. As often as something changes.
 */
export interface Loading {
  format: "design-round-message";
  version: 1;
  says: "loading";
  done?: number;
  words?: string;
}
/**
 * From the game: begin will be answered at once.
 */
export interface Ready {
  format: "design-round-message";
  version: 1;
  says: "ready";
}
/**
 * From the game: what was asked for in this turn is on the screen now.
 */
export interface Shown {
  format: "design-round-message";
  version: 1;
  says: "shown";
  turn: Turn;
}
/**
 * From the game: the person pressed a key that belongs to the page.
 */
export interface Key {
  format: "design-round-message";
  version: 1;
  says: "key";
  key: string;
}
/**
 * From the game: whether Escape closes something in the game now. Until it says the opposite, the page does not promise that Escape leads back. Left out, Escape always belongs to the page.
 */
export interface Escape {
  format: "design-round-message";
  version: 1;
  says: "escape";
  isTaken: boolean;
}
/**
 * From the game: it cannot start. The person reads the words.
 */
export interface Failed {
  format: "design-round-message";
  version: 1;
  says: "failed";
  words: string;
}
