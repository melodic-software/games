import type { Values } from "../core/settings.ts";

export const isShortcut = (
  { altKey, shiftKey, code }: KeyboardEvent,
  { shortcut }: Pick<Values, "shortcut">,
): boolean => altKey && shiftKey && code === `Key${shortcut.at(-1)}`;
