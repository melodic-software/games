import { icon, make, openMenu } from "@melodic-software/design-system";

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
const inOrderOfArrowDown = [
  "left",
  "top-left",
  "bottom-left",
  "mark",
  "floating",
  "top-right",
  "bottom-right",
  "right",
  "bottom",
] as const satisfies readonly Position[];
const withoutAPlace: readonly Position[] = ["mark", "floating"];

function kindOf(position: (typeof inOrderOfArrowDown)[number]) {
  if (isSide(position)) {
    return "side";
  }
  return position === "mark" || position === "floating" ? position : "corner";
}

interface Positioned extends Pick<Dock, "at" | "goTo" | "takenBy"> {
  readonly titleOfWindow: string;
  readonly offers: readonly Position[];
}
type Choose = Parameters<NonNullable<NonNullable<Parameters<typeof openMenu>[3]>["above"]>>[0];

const weightOfOtherRow = 2;
function nearestAcross(
  from: HTMLElement,
  all: readonly HTMLElement[],
  across: number,
): HTMLElement | undefined {
  const middleOf = (one: HTMLElement): readonly [number, number] => {
    const { left, top, width, height } = one.getBoundingClientRect();
    return [left + width / 2, top + height / 2];
  };
  const [x, y] = middleOf(from);
  const distanceTo = (one: HTMLElement): number => {
    const [toX, toY] = middleOf(one);
    const along = (toX - x) * across;
    return along > 1 ? along + weightOfOtherRow * Math.abs(toY - y) : Number.POSITIVE_INFINITY;
  };
  const [nearest] = all
    .map((one) => ({ one, distance: distanceTo(one) }))
    .filter(({ distance }) => Number.isFinite(distance))
    .toSorted((one, other) => one.distance - other.distance);
  return nearest?.one;
}

function pictureOfScreen(
  { at, goTo, takenBy, titleOfWindow, offers }: Positioned,
  choose: Choose,
): HTMLElement {
  const areas = inOrderOfArrowDown.flatMap((position) => {
    const other = takenBy(position);
    if (other === undefined && !offers.includes(position)) {
      return [];
    }
    const isHere = position === at();
    const name = word(`dock.${position}`);
    const nameIfNoPlace = withoutAPlace.includes(position) ? name : "";
    const help = isHere ? word("dock.isHere") : word(`dock.${kindOf(position)}Help`);
    const area = make(
      "button",
      {
        type: "button",
        class: "position",
        role: "menuitemradio",
        "aria-checked": String(isHere),
        "aria-disabled": other === undefined ? undefined : "true",
        "aria-label": name,
        title: other === undefined ? help : word("dock.taken", { title: other }),
        "data-at": position,
        onclick: (press: MouseEvent) => {
          if (other === undefined) {
            choose(press, () => goTo(position));
          }
        },
      },
      make("span", {}, isHere ? titleOfWindow : (other ?? nameIfNoPlace)),
    );
    return [area];
  });
  const picture = make("div", { class: "positions" }, ...areas);
  picture.addEventListener("keydown", (event) => {
    const across = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (across !== undefined) {
      event.preventDefault();
      nearestAcross(event.target as HTMLElement, areas, across)?.focus();
    }
  });
  return picture;
}

export function positionKey(positioned: Positioned) {
  let shown: Position | undefined;
  const face = {
    words: "",
    icon: "move",
    name: word("dock.position"),
    class: "position-key",
  } as const;
  const press = (): void => {
    const above = (choose: Choose): HTMLElement => pictureOfScreen(positioned, choose);
    openMenu(key, word("dock.position"), [], { above });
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
