import { icon, openMenu } from "@melodic-software/design-system";

import { isSide, type Place } from "../../core/docking.ts";
import { asControl } from "../controls.ts";
import { quietKey } from "../keys.ts";
import { word } from "../strings.ts";
import type { Dock } from "./dock.ts";

const screen = "M1.5 2.5h13v11h-13z";
const windowIn: Readonly<Record<Place, string>> = {
  "bottom-right": "M8.5 8h4v3.5h-4zM8.5 9.75h4",
  "bottom-left": "M3.5 8h4v3.5h-4zM3.5 9.75h4",
  "top-right": "M8.5 4.5h4V8h-4zM8.5 6.25h4",
  "top-left": "M3.5 4.5h4V8h-4zM3.5 6.25h4",
  left: "M6.5 2.5v11M4 2.5v11",
  right: "M9.5 2.5v11M12 2.5v11",
  bottom: "M1.5 9h13M1.5 11.3h13",
  mark: "M8 5.5v5M5.5 8h5",
  panel: "M8.5 5h4v6.5h-4zM8.5 8.5h4",
  loose: "M5.5 5.5h5v5h-5z",
};

function kindOf(place: Place) {
  if (isSide(place)) {
    return "side";
  }
  return place === "mark" || place === "panel" || place === "loose" ? place : "corner";
}

interface Placed extends Pick<Dock, "at" | "goTo"> {
  readonly offers: () => readonly Place[];
}
export function placeKey({ at, goTo, offers }: Placed) {
  let shown: Place | undefined;
  const face = { words: "", icon: "move", name: word("dock.place"), class: "place-key" } as const;
  const press = (): void => {
    openMenu(
      key,
      word("dock.place"),
      offers().map((place) => ({
        words: word(`dock.${place}`),
        help: word(`dock.${kindOf(place)}Help`),
        ...(place === at() && { note: word("dock.isHere") }),
        choose: () => goTo(place),
      })),
    );
  };
  const key = asControl("place", quietKey(face, press));
  key.ariaHasPopup = "menu";
  return {
    key,
    show(place: Place): void {
      if (place !== shown) {
        shown = place;
        const picture = { name: `place-${place}`, lines: screen + windowIn[place] };
        key.querySelector(".icon")?.replaceWith(icon(picture));
        key.title = word(`dock.${place}`);
      }
    },
  };
}
