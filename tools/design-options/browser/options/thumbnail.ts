import { icon, make } from "@melodic-software/design-system";

import type { PlannedShow } from "../../core/plan.ts";
import { copiesOf } from "../media/piece.ts";

/**
 * A show in a small place. `isClose` shows only the part that the question is about, so that a
 * picture as large as a thumb still says something.
 */
export function smallPicture(
  show: PlannedShow | undefined,
  { isClose = false, wide }: { readonly isClose?: boolean; readonly wide: string },
): HTMLElement {
  if (!show) {
    return make("span", { class: "small-picture" });
  }
  if (show.kind === "video") {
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
    return make("span", { class: "small-picture small-sound" }, icon("play"));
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
