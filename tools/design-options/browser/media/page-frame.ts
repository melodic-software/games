import { make } from "@melodic-software/design-system";

import type { PlannedShow } from "../../core/plan.ts";

/** A whole page that somebody made. It runs, and reaches neither this page nor the network. */
export const pageFrame = ({ address, name }: PlannedShow, isToSee = false): HTMLIFrameElement =>
  make("iframe", {
    class: "page-frame",
    sandbox: "allow-scripts",
    src: address,
    title: name,
    inert: isToSee,
  });

/** The same as a window of usual width would show it, scaled to its place. It takes no click, no key and no focus. */
export const smallPage = (show: PlannedShow): HTMLElement =>
  make("span", { class: "small-picture small-page" }, pageFrame(show, true));
