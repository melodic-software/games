export const pageWorld =
  (name: string) =>
  (isHeld: boolean): void => {
    dispatchEvent(new CustomEvent(name, { detail: isHeld ? "hold" : "go on" }));
  };
