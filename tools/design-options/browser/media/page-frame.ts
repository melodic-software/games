import { make } from "@melodic-software/design-system";

import type { PlannedShow } from "../../core/plan.ts";
import { placesOf } from "../live-preview/talk.ts";

/** A whole page that somebody made. It comes from a place apart, so that an endless loop in it does not stop this page. */
export const pageFrame = ({ address, name }: PlannedShow, isToSee = false): HTMLIFrameElement =>
  make("iframe", {
    class: "page-frame",
    sandbox: "allow-scripts",
    src: placesOf(new URL(address, location.href).href, location.href)[0],
    title: name,
    inert: isToSee,
  });

/** The same as a window of usual width would show it, scaled to its place. It takes no click, no key and no focus. */
export const smallPage = (show: PlannedShow): HTMLElement =>
  make("span", { class: "small-picture small-page" }, pageFrame(show, true));
