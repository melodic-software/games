export type CommandName =
  "none-left" | "skip" | "undo" | "favorite" | "guide" | "ask-skipped-again" | "finish";
export type Command =
  { readonly does: "press"; readonly number: number } | { readonly does: CommandName };
/** Hands over a command, with the moment it was given in milliseconds since the page began. */
export type Take = (command: Command, at?: number) => void;

const commandOf: Readonly<Record<string, CommandName>> = {
  " ": "skip",
  "?": "guide",
  backspace: "undo",
  enter: "finish",
  l: "favorite",
  s: "ask-skipped-again",
  x: "none-left",
};

/** What a key means. A key that is held down counts once. Number keys work on every keyboard layout. */
export function commandFrom(event: KeyboardEvent): Command | undefined {
  const isShortcut = event.ctrlKey || event.metaKey || event.altKey;
  if (isShortcut || event.repeat) {
    return undefined;
  }
  const number = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1];
  if (number) {
    return { does: "press", number: Number(number) };
  }
  const does = commandOf[event.key.toLowerCase()];
  return does && { does };
}
