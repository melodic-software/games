import { make } from "@melodic-software/design-system";

import type { PlannedShow } from "../../core/plan.ts";
import { copyAt, type Point } from "./piece.ts";

interface Asked {
  readonly show: PlannedShow | undefined;
  readonly spot: Point;
  readonly wide: number;
}

/** A piece of a picture, larger, with a spot in its middle or as near to it as the edge allows. */
export function closeLook(look: string) {
  const node = make("span", { class: `close-look ${look}` });
  return {
    node,
    show({ show, spot: [across, down], wide }: Asked): void {
      const copy = show && copyAt(show, wide * devicePixelRatio);
      node.style.setProperty("--seen", copy === undefined ? "none" : `url("${copy}")`);
      node.style.setProperty("--across", String(across));
      node.style.setProperty("--down", String(down));
      node.style.setProperty("--shape", String(show?.shape ?? 1));
    },
  };
}
