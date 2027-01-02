import type { Comfort } from "../accessibility-settings/accessibility-settings.ts";
import { button } from "../controls/button.ts";
import { radioGroup } from "../controls/radio-group.ts";
import { make } from "../dom/element.ts";
import { word } from "../strings.ts";
import type { KeyAction } from "./key-actions.ts";

export type HelpRow = Pick<KeyAction, "group" | "shown" | "does">;
interface Given {
  readonly actions: readonly KeyAction[];
  readonly comfort: Comfort;
  readonly also?: readonly HelpRow[];
}

/** Every key on this screen in one sheet, with the size of the letters and the amount of movement. */
export function keyHelp({ actions, comfort, also = [] }: Given) {
  const close = (): void => node.close();
  const groups = Map.groupBy([...actions, ...also], ({ group }) => group);
  const row = ({ shown, does }: HelpRow): HTMLElement =>
    make("div", {}, make("dt", {}, make("kbd", {}, shown)), make("dd", {}, does));
  const size = radioGroup({
    name: word("comfort.sizeOfLetters"),
    now: comfort.size,
    options: [
      { value: "normal", words: word("comfort.normal") },
      { value: "large", words: word("comfort.large") },
      { value: "largest", words: word("comfort.largest") },
    ],
    choose: comfort.setSize,
  });
  const movement = radioGroup({
    name: word("comfort.movementOnScreen"),
    now: comfort.movement,
    options: [
      { value: "normal", words: word("comfort.normal") },
      { value: "less", words: word("comfort.less") },
    ],
    choose: comfort.setMovement,
  });
  const node = make(
    "dialog",
    { class: "sheet key-help", "aria-label": word("keys.title") },
    make(
      "header",
      {},
      make("h2", { class: "title" }, word("keys.title")),
      button({ words: word("keys.close"), shortcut: word("keys.escape") }, close, "small"),
    ),
    make(
      "div",
      { class: "key-help-groups" },
      ...[...groups].map(([name, rows]) =>
        make("section", {}, make("h3", {}, name), make("dl", {}, ...rows.map(row))),
      ),
    ),
    make(
      "footer",
      {},
      make("div", {}, make("h3", {}, word("comfort.letters")), size.node),
      make("div", {}, make("h3", {}, word("comfort.movement")), movement.node),
    ),
  );
  node.addEventListener("click", (event) => {
    if (event.target === node) {
      close();
    }
  });
  return {
    node,
    open(): void {
      size.show(comfort.size);
      movement.show(comfort.movement);
      node.showModal();
    },
  };
}
