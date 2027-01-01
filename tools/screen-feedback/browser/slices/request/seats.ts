import { make } from "@melodic-software/design-system";

import type { PanelPart } from "../../slice.ts";
import { word } from "../../strings.ts";

interface Pieces {
  readonly head: HTMLElement;
  readonly front: readonly HTMLElement[];
  readonly rest: HTMLElement;
  readonly foot: HTMLElement;
}

export function seatsOf({ head, front, rest, foot }: Pieces) {
  const seat = (name: string): HTMLElement =>
    make("div", { class: `request request-in-${name}`, hidden: true });
  const seats = {
    header: seat("header"),
    front: seat("front"),
    first: seat("first"),
    footer: seat("footer"),
  };
  Object.assign(seats.front, { role: "group", ariaLabel: word("request.window") });
  seats.header.append(head);
  seats.front.append(...front);
  seats.first.append(rest);
  seats.footer.append(foot);
  const all = Object.values(seats);
  return {
    all,
    parts(show: PanelPart["show"]): readonly PanelPart[] {
      const nothing = (): void => undefined;
      return [
        { node: seats.header, place: "header", show: nothing },
        { node: seats.front, place: "front", show: nothing },
        { node: seats.footer, place: "footer", show: nothing },
        { node: seats.first, place: "first", show },
      ];
    },
    holds: (one: Element | null): boolean => all.some((seat) => seat.contains(one)),
    root: (): ShadowRoot => seats.first.getRootNode() as ShadowRoot,
    show(isShown: boolean): void {
      for (const seat of all) {
        seat.hidden = !isShown;
      }
    },
  };
}
