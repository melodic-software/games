type Press = () => void;
export type SingleKeyShortcut = readonly [letter: string, press: Press];

const fields: readonly string[] = ["TEXTAREA", "INPUT", "SELECT"];

export function openSingleKeyShortcuts(root: ShadowRoot, all: readonly SingleKeyShortcut[]) {
  const presses = new Map(all);
  let areOn: boolean | undefined;
  const isMeantOtherwise = (event: KeyboardEvent): boolean =>
    event.defaultPrevented ||
    event.repeat ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    (event.target instanceof Element && fields.includes(event.target.tagName)) ||
    root.querySelector("dialog[open]") !== null;
  root.addEventListener("keydown", (given) => {
    const event = given as KeyboardEvent;
    const press = presses.get(event.key.toUpperCase());
    if (areOn && press && !isMeantOtherwise(event)) {
      event.preventDefault();
      press();
    }
  });
  return {
    show(next: boolean): void {
      if (next === areOn) {
        return;
      }
      areOn = next;
      for (const key of root.querySelectorAll<HTMLElement>("[data-letter]")) {
        const { letter = "" } = key.dataset;
        if (next) {
          key.setAttribute("aria-keyshortcuts", letter);
        } else {
          key.removeAttribute("aria-keyshortcuts");
        }
      }
    },
  };
}
