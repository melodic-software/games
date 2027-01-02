import { icon, make } from "@melodic-software/design-system";

import { isPage, type PlannedShow } from "../../core/plan.ts";
import { smallPage } from "../media/page-frame.ts";
import { copiesOf } from "../media/piece.ts";

const pageIcon = { name: "page", lines: "M2 3h12v10H2zM2 6h12M4 4.5h.1M6 4.5h.1" };

/**
 * A show in a small place. `isClose` shows only the part that the question is about, so that a
 * picture as large as a thumb still says something. A page has no such part, and gets a sign.
 */
export function smallPicture(
  show: PlannedShow | undefined,
  { isClose = false, wide }: { readonly isClose?: boolean; readonly wide: string },
): HTMLElement {
  if (!show) {
    return make("span", { class: "small-picture" });
  }
  if (show.kind === "film") {
    return make("video", {
      class: "small-picture",
      src: `${show.address}#t=0.1`,
      preload: "metadata",
      muted: true,
      playsinline: true,
      tabindex: "-1",
    });
  }
  if (show.kind === "sound") {
    return make("span", { class: "small-picture small-icon" }, icon("play"));
  }
  if (isPage(show)) {
    return isClose
      ? make("span", { class: "small-picture small-icon" }, icon(pageIcon))
      : smallPage(show);
  }
  const copies = copiesOf(show, isClose).map(({ address, width }) => `${address} ${width}w`);
  return make("img", {
    class: "small-picture",
    alt: "",
    draggable: "false",
    ...(copies.length > 0 && { sizes: wide, srcset: copies.join(", ") }),
    src: `${show.address}${isClose ? "?close" : ""}`,
  });
}
