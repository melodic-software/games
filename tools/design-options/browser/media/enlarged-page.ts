import { cap, make, say } from "@melodic-software/design-system";

import { leadsOut, type PlannedShow } from "../../core/plan.ts";
import { word } from "../strings.ts";
import { pageFrame } from "./page-frame.ts";

/** One page in the whole window, to scroll and use. The way back stands outside of its frame, and Esc in the frame leads back as well. */
export function openEnlarged() {
  const name = make("h2", { class: "title" });
  const back = cap(
    { words: word("page.back"), shortcut: word("key.esc"), icon: "back" },
    leave,
    "go",
  );
  const place = make("div", { class: "enlarged-place" });
  const node = make(
    "dialog",
    { class: "enlarged takes-hands" },
    make("header", { class: "panel" }, back, name),
    place,
  );
  let frame: HTMLIFrameElement | undefined;
  function leave(): void {
    node.close();
    frame?.remove();
    window.focus();
  }
  node.addEventListener("cancel", (event) => {
    event.preventDefault();
    leave();
  });
  const over = new AbortController();
  addEventListener(
    "message",
    ({ source, data }) => {
      if (node.open && source === frame?.contentWindow && data === leadsOut) {
        leave();
      }
    },
    { signal: over.signal },
  );

  return {
    node,
    dispose: () => over.abort(),
    open(show: PlannedShow): void {
      const opener = (node.getRootNode() as ShadowRoot).activeElement;
      if (opener instanceof HTMLElement && !opener.matches(":focus-visible")) {
        opener.blur();
      }
      say(name, show.name);
      node.setAttribute("aria-label", show.name);
      frame = pageFrame(show);
      place.replaceChildren(frame);
      node.showModal();
    },
  };
}
