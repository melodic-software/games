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
  seats.first.append(rest);
  const all = Object.values(seats);
  let isSmall: boolean | undefined;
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
    stand(next: boolean): void {
      if (next === isSmall) {
        return;
      }
      isSmall = next;
      if (next) {
        seats.header.append(head);
        seats.front.append(...front);
        seats.footer.append(foot);
      } else {
        seats.first.append(head, ...front, foot);
      }
    },
    show(isShown: boolean): void {
      for (const seat of all) {
        seat.hidden = !isShown || seat.childElementCount === 0;
      }
    },
  };
}
