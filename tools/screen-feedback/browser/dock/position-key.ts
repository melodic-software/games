import { icon, openMenu } from "@melodic-software/design-system";

import { isSide, type Position } from "../../core/docking.ts";
import { asControl } from "../controls.ts";
import { quietButton } from "../keys.ts";
import { word } from "../strings.ts";
import type { Dock } from "./dock.ts";

const screen = "M1.5 2.5h13v11h-13z";
const windowIn: Readonly<Record<Position, string>> = {
  "bottom-right": "M8.5 8h4v3.5h-4zM8.5 9.75h4",
  "bottom-left": "M3.5 8h4v3.5h-4zM3.5 9.75h4",
  "top-right": "M8.5 4.5h4V8h-4zM8.5 6.25h4",
  "top-left": "M3.5 4.5h4V8h-4zM3.5 6.25h4",
  left: "M6.5 2.5v11M4 2.5v11",
  right: "M9.5 2.5v11M12 2.5v11",
  bottom: "M1.5 9h13M1.5 11.3h13",
  mark: "M8 5.5v5M5.5 8h5",
  panel: "M8.5 5h4v6.5h-4zM8.5 8.5h4",
  floating: "M5.5 5.5h5v5h-5z",
};

function kindOf(position: Position) {
  if (isSide(position)) {
    return "side";
  }
  return position === "mark" || position === "panel" || position === "floating"
    ? position
    : "corner";
}

interface Positioned extends Pick<Dock, "at" | "goTo" | "takenBy"> {
  readonly offers: readonly Position[];
}
export function positionKey({ at, goTo, takenBy, offers }: Positioned) {
  let shown: Position | undefined;
  const face = {
    words: "",
    icon: "move",
    name: word("dock.position"),
    class: "position-key",
  } as const;
  const press = (): void => {
    openMenu(
      key,
      word("dock.position"),
      offers.map((position) => {
        const title = takenBy(position);
        const whyNot = title === undefined ? undefined : word("dock.taken", { title });
        return {
          words: word(`dock.${position}`),
          help: whyNot ?? word(`dock.${kindOf(position)}Help`),
          ...(position === at() && { note: word("dock.isHere") }),
          ...(whyNot !== undefined && { isOff: true, note: whyNot }),
          choose: () => goTo(position),
        };
      }),
    );
  };
  const key = asControl("position", quietButton(face, press));
  key.ariaHasPopup = "menu";
  return {
    key,
    show(position: Position): void {
      if (position !== shown) {
        shown = position;
        const picture = { name: `position-${position}`, lines: screen + windowIn[position] };
        key.querySelector(".icon")?.replaceWith(icon(picture));
        key.title = word(`dock.${position}`);
      }
    },
  };
}
