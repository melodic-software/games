import type { Values } from "../core/settings.ts";

/** Begins the tool from anywhere on the page. */
export const isShortcut = (
  { altKey, shiftKey, code }: KeyboardEvent,
  { shortcut }: Pick<Values, "shortcut">,
): boolean => altKey && shiftKey && code === `Key${shortcut.at(-1)}`;
