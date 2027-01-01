import { cap, make, say } from "@melodic-software/design-system";

import type { PlannedShow } from "../../core/plan.ts";
import { word } from "../strings.ts";
import { pageFrame } from "./page-frame.ts";

/** One page in the whole window, to scroll and use. The way back stands outside of its frame. */
export function openEnlarged() {
  const name = make("h2", { class: "title" });
  const hint = make("p", { class: "enlarged-hint", role: "status" });
  const back = cap(
    { words: word("page.back"), shortcut: word("key.esc"), icon: "back" },
    leave,
    "go",
  );
  const place = make("div", { class: "enlarged-place" });
  const node = make(
    "dialog",
    { class: "enlarged takes-hands" },
    make("header", { class: "panel" }, back, name, hint),
    place,
  );
  const held = (): Element | null => (node.getRootNode() as ShadowRoot).activeElement;
  const tellWhoHasKeys = (): void => {
    const hasPageKeys = node.open && held()?.parentElement === place;
    back.classList.toggle("no-shortcuts", hasPageKeys);
    say(hint, hasPageKeys ? word("page.hasKeys") : "");
  };
  function leave(): void {
    node.close();
    place.replaceChildren();
    tellWhoHasKeys();
    window.focus();
  }
  node.addEventListener("cancel", (event) => {
    event.preventDefault();
    leave();
  });
  const over = new AbortController();
  for (const change of ["blur", "focus"]) {
    addEventListener(change, tellWhoHasKeys, { signal: over.signal });
  }

  return {
    node,
    dispose: () => over.abort(),
    open(show: PlannedShow): void {
      const opener = held();
      if (opener instanceof HTMLElement && !opener.matches(":focus-visible")) {
        opener.blur();
      }
      say(name, show.name);
      node.setAttribute("aria-label", show.name);
      place.replaceChildren(pageFrame(show));
      node.showModal();
    },
  };
}
