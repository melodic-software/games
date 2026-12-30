/** Asks the script beside the page to hold its world, by an event with a name that only the two know. */
export const pageWorld =
  (name: string) =>
  (isHeld: boolean): void => {
    dispatchEvent(new CustomEvent(name, { detail: isHeld ? "hold" : "go on" }));
  };
