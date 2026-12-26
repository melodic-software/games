/** Whether this person writes on the glass, where the return key begins a new line. */
export const hasTouchKeys = (): boolean =>
  matchMedia("(hover: none) and (pointer: coarse)").matches;

const keyOfHalfTypedLetter = 229;

const isHalfTyped = ({ isComposing, keyCode }: KeyboardEvent): boolean =>
  isComposing || keyCode === keyOfHalfTypedLetter;

/** Enter sends, unless it begins a new line or ends a letter that is still being put together. */
export const isEnterToSend = (event: KeyboardEvent): boolean =>
  event.key === "Enter" && !event.shiftKey && !isHalfTyped(event) && !hasTouchKeys();
