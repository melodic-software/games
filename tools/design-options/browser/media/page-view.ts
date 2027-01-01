import { cap, make } from "@melodic-software/design-system";

import { pageKey } from "../../core/marks.ts";
import type { PlannedShow } from "../../core/plan.ts";
import { word } from "../strings.ts";
import { smallPage } from "./page-frame.ts";

/** A page in the place of a picture. A press enlarges it. */
export function openPageView(enlarge: (show: PlannedShow) => void) {
  let shown: PlannedShow | undefined;
  let hung: { readonly show: PlannedShow; readonly small: HTMLElement }[] = [];
  const press = (): void => {
    if (shown) {
      enlarge(shown);
    }
  };
  const node = make("button", {
    type: "button",
    class: "page-view",
    tabindex: "-1",
    "aria-hidden": "true",
    hidden: true,
    onclick: press,
  });
  const key = cap({ words: word("page.enlarge"), shortcut: pageKey.enlarge }, press, "small");
  key.hidden = true;

  return {
    node,
    key,
    enlarge: press,
    get isShown(): boolean {
      return shown !== undefined;
    },
    hang(shows: readonly PlannedShow[], hasShortcut: boolean): void {
      hung = shows.map((show) => ({ show, small: smallPage(show) }));
      node.replaceChildren(...hung.map(({ small }) => small));
      key.classList.toggle("no-shortcuts", !hasShortcut);
    },
    show(next: PlannedShow | undefined): void {
      shown = next;
      key.setAttribute("aria-label", word("page.enlargeOne", { name: next?.name ?? "" }));
      node.hidden = !next;
      key.hidden = !next;
      for (const { show, small } of hung) {
        small.hidden = show !== next;
      }
    },
  };
}
