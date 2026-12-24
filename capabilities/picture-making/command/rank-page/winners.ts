import { make } from "@melodic-software/screen-parts";

import type { Outcome } from "./answer.ts";
import { pictureAddress } from "./ask-program.ts";
import { word } from "./words.ts";

type State = "open" | "won" | "none" | "skipped";

function stateOf({ state, ranked }: Outcome): State {
  if (state === "begun") {
    return "open";
  }
  if (state === "skipped") {
    return "skipped";
  }
  return ranked.length > 0 ? "won" : "none";
}

/** One small place for each set. It shows how far you are, and fills with the pictures you put first. */
export function openWinners(sets: number) {
  const cells = Array.from({ length: sets }, () => {
    const image = make("img", { alt: "", fetchpriority: "low", hidden: true });
    return { node: make("li", { class: "winner" }, image), image };
  });
  const node = make(
    "ol",
    { class: "winners", "aria-label": word("strip.winners") },
    ...cells.map((cell) => cell.node),
  );
  node.style.setProperty("--sets", `${sets}`);

  return {
    node,
    cellOf: (set: number): HTMLElement | undefined => cells[set]?.node,
    land(set: number): void {
      for (const [index, cell] of cells.entries()) {
        cell.node.classList.toggle("landing", index === set);
      }
    },
    show(outcomes: readonly Outcome[], current: number | undefined): void {
      for (const [set, { node: cell, image }] of cells.entries()) {
        const outcome = outcomes[set];
        const state = outcome ? stateOf(outcome) : "open";
        const picture = state === "won" ? (outcome?.ranked[0]?.picture ?? "") : "";
        const address = picture && pictureAddress(picture);
        cell.toggleAttribute("aria-current", set === current);
        cell.dataset["state"] = state;
        if ((image.getAttribute("src") ?? "") !== address) {
          image.hidden = address === "";
          image.setAttribute("src", address);
        }
      }
    },
  };
}
