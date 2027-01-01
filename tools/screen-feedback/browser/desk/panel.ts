import { make, setLatched } from "@melodic-software/design-system";

import { quietKey } from "../keys.ts";
import type { Contribution, PanelWindow, View } from "../slice.ts";
import { word } from "../strings.ts";
import { offeredTools } from "./offered-tools.ts";

const narrow = "(width < 480px)";

export function openPanel(parts: readonly Contribution[]) {
  const windows = parts.filter((part) => part.place === "window");
  const keys = new Map<Contribution, HTMLButtonElement>(
    windows.flatMap((one) => (one.atFirst === "closed" ? [[one, keyOf(one)]] : [])),
  );
  const at = (...places: readonly Contribution["place"][]): Contribution[] =>
    parts.filter(({ place }) => places.includes(place));
  const nodesAt = (...places: readonly Contribution["place"][]): HTMLElement[] =>
    at(...places).map(({ node }) => node);
  const keysOfPanel = at("tools", "window").flatMap((part) =>
    part.place === "window" ? (keys.get(part) ?? []) : part.node,
  );
  const fold = quietKey({ words: "", icon: "down", name: word("panel.fold") }, () =>
    setFolded(!node.hasAttribute("data-folded")),
  );
  const node = make(
    "section",
    { class: "desk panel takes-hands", role: "region", "aria-label": word("panel.title") },
    make(
      "header",
      {},
      make(
        "div",
        { class: "name" },
        make("h2", { class: "title" }, word("panel.title")),
        ...nodesAt("header"),
      ),
      make("div", { class: "keys" }, ...keysOfPanel, fold),
    ),
    make("div", { class: "foldable" }, ...nodesAt("body", "window")),
    make("footer", {}, ...nodesAt("footer")),
  );
  function keyOf(one: PanelWindow): HTMLButtonElement {
    const { name, icon, title, help, node: inside } = one;
    const key = quietKey({ words: "", icon, name: title, help, class: "opens-window" }, () =>
      openWindow(inside.hidden ? name : undefined),
    );
    inside.hidden = true;
    inside.classList.add("behind-key");
    for (const part of [key, inside]) {
      part.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !event.defaultPrevented && !inside.hidden) {
          event.stopPropagation();
          openWindow();
          key.focus();
        }
      });
    }
    return key;
  }
  function openWindow(name?: string): void {
    for (const one of windows) {
      const key = keys.get(one);
      if (!key) {
        continue;
      }
      const [wasOpen, isOpen] = [!one.node.hidden, one.name === name];
      one.node.hidden = !isOpen;
      if (isOpen !== wasOpen) {
        setLatched(key, isOpen);
      }
      if (isOpen && !wasOpen) {
        one.opened?.();
      }
      if (isOpen) {
        key.focus();
      }
    }
  }
  function setFolded(isFolded: boolean): void {
    node.toggleAttribute("data-folded", isFolded);
    fold.ariaExpanded = String(!isFolded);
    fold.ariaLabel = word(isFolded ? "panel.unfold" : "panel.fold");
    fold.title = fold.ariaLabel;
  }
  setFolded(matchMedia(narrow).matches);
  const tools = offeredTools(node);
  return {
    node,
    openWindow,
    unfold: () => setFolded(false),
    offerTools: tools.offer,
    focus(): void {
      node.tabIndex = -1;
      node.focus();
      node.addEventListener("blur", () => node.removeAttribute("tabindex"), { once: true });
    },
    show(view: View): void {
      for (const part of parts) {
        part.show(view);
      }
      tools.show(view.tool);
    },
  };
}
