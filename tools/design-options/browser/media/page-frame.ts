import { make } from "@melodic-software/design-system";

import { hereAddress, type PlannedShow, showsAddress } from "../../core/plan.ts";
import { placesOf } from "../live-preview/talk.ts";
import { word } from "../strings.ts";

/** A whole page that somebody made. It comes from a place apart, so that an endless loop in it does not stop this page. A window can outlive its round, and then another round or program can answer there. So the frame first asks whether the page is still there. */
export function pageFrame({ address, name }: PlannedShow, isToSee = false): HTMLIFrameElement {
  const frame = make("iframe", {
    class: "page-frame",
    sandbox: "allow-scripts",
    title: name,
    inert: isToSee,
  });
  const [src] = placesOf(new URL(address, location.href).href, location.href);
  void fetch(address.replace(showsAddress, hereAddress))
    .then((answer) => answer.json())
    .catch(() => undefined)
    .then((told) => (told?.isHere ? { src } : { srcdoc: `<h1>${word("page.gone")}</h1>` }))
    .then((content) => Object.assign(frame, content));
  return frame;
}

/** The same as a window of usual width would show it, scaled to its place. It takes no click, no key and no focus. */
export const smallPage = (show: PlannedShow): HTMLElement =>
  make("span", { class: "small-picture small-page" }, pageFrame(show, true));
