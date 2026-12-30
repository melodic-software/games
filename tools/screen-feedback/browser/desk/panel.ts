import { make, quietKey } from "@melodic-software/design-system";

import type { Contribution, View } from "../slice.ts";
import { word } from "../strings.ts";

const narrow = "(width < 480px)";

/** Holds what the slices add, in the order in which they are given. */
export function openPanel(parts: readonly Contribution[]) {
  const at = (place: Contribution["place"]): HTMLElement[] =>
    parts.filter((part) => part.place === place).map(({ node }) => node);
  const fold = quietKey({ words: "", icon: "down", name: word("panel.fold") }, () =>
    setFolded(!node.hasAttribute("data-folded")),
  );
  const node = make(
    "section",
    {
      class: "desk panel takes-hands",
      role: "region",
      "aria-label": word("panel.title"),
    },
    make(
      "header",
      {},
      make(
        "div",
        { class: "name" },
        make("h2", { class: "title" }, word("panel.title")),
        ...at("header"),
      ),
      make("div", { class: "keys" }, ...at("tools"), fold),
    ),
    make("div", { class: "foldable" }, ...at("body"), make("footer", {}, ...at("footer"))),
  );
  function setFolded(isFolded: boolean): void {
    node.toggleAttribute("data-folded", isFolded);
    fold.ariaExpanded = String(!isFolded);
    fold.ariaLabel = word(isFolded ? "panel.unfold" : "panel.fold");
    fold.title = fold.ariaLabel;
  }
  setFolded(matchMedia(narrow).matches);
  return {
    node,
    unfold: () => setFolded(false),
    // Why: a click beside a key must not take the focus from the field, so the panel takes it only here.
    focus(): void {
      node.tabIndex = -1;
      node.focus();
      node.addEventListener("blur", () => node.removeAttribute("tabindex"), { once: true });
    },
    show(view: View): void {
      for (const part of parts) {
        part.show(view);
      }
    },
  };
}
