import { make } from "@melodic-software/design-system";

import { hereAddress, type PlannedShow, showsAddress } from "../../core/plan.ts";
import { placesOf } from "../live-preview/talk.ts";
import { word } from "../strings.ts";

/** A whole page that somebody made. It comes from a place apart, so that an endless loop in it does not stop this page. A window can outlive its round, and then another round or program can answer there. So the frame first asks whether the page is still there. A frame never says that its file is missing, so this does, with an "error" as a picture has it. */
export function pageFrame({ address, name }: PlannedShow, isToSee = false): HTMLIFrameElement {
  const frame = make("iframe", {
    class: "page-frame",
    sandbox: "allow-scripts",
    title: name,
    inert: isToSee,
    "data-address": address,
  });
  loadPage(frame);
  return frame;
}
export function loadPage(frame: HTMLIFrameElement): void {
  const { address = "" } = frame.dataset;
  const [src = address] = placesOf(new URL(address, location.href).href, location.href);
  void fetch(address.replace(showsAddress, hereAddress))
    .then((answer) => answer.json())
    .catch(() => undefined)
    .then((told) => {
      if (told?.isHere && !told.isMissing) {
        frame.src = src;
        frame.removeAttribute("srcdoc");
        return;
      }
      if (!told?.isHere) {
        frame.srcdoc = `<h1>${word("page.gone")}</h1>`;
      }
      frame.dispatchEvent(new Event("error"));
    });
}

/** The same as a window of usual width would show it, scaled to its place. It takes no click, no key and no focus. */
export const smallPage = (show: PlannedShow): HTMLElement =>
  make("span", { class: "small-picture small-page" }, pageFrame(show, true));
