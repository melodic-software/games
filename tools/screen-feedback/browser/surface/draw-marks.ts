import { make } from "@melodic-software/design-system";

import { movedApart } from "../../core/apart.ts";
import type { MovedMark, Places } from "../../core/contracts.ts";
import { ownKindOf } from "../../core/own-targets.ts";
import { type Box, type Point, pathOfDrawing } from "../../core/shapes.ts";
import { type ContextThing, contextMenuOf } from "../context-menu-of.ts";
import { boxOf } from "./box-of.ts";
import { follow } from "./follow.ts";
import { goTo } from "./go-to.ts";
import { type Handled, openHandles } from "./handles.ts";
import { type Line, line } from "./line.ts";
import { type Look, lookAt, type Marked, pinOf, whereIs } from "./look-at.ts";
import type { Finder } from "./resolve.ts";
import { rectAround, seenBoxOf } from "./things.ts";

export interface Mark extends Marked {
  readonly comment?: string;
  readonly number?: number;
  readonly label?: string;
  readonly status: string;
  readonly isFollowed: boolean;
  readonly hasUnread: boolean;
  readonly isBeingWritten: boolean;
  readonly isHidden: boolean;
  readonly isOnlyFollowed?: boolean;
}
export const askedMark = "asked";
interface Given {
  readonly host: HTMLElement;
  readonly finder: Finder;
  readonly tell: (places: Places) => void;
  readonly changed: (next: Handled) => void;
  readonly moved: (marks: readonly MovedMark[]) => void;
  readonly frameMoved: () => void;
  readonly pageChanged: () => void;
  readonly numbered: (numbers: readonly Box[]) => void;
  readonly opened: (comment: string) => void;
}
interface Seeing {
  readonly letSee: (box: Box | undefined) => void;
  readonly withoutFlash?: boolean | undefined;
}
interface Drawn {
  readonly mark: Mark;
  readonly drawing: Line;
  readonly pin?: HTMLElement;
}
const pathShown = (now: Look, carried: Handled["drawing"] | undefined): string =>
  carried ? pathOfDrawing(carried) : now.path;
function seenOf({ isWords, box, things }: Look): Pick<Look, "box"> {
  const element = things[0]?.[0];
  return { box: isWords || !element ? box : seenBoxOf(element) };
}
const fromEdge = 2;
const besideHandle = 6;
const pinOutside = 0.6;
const betweenPins = 2;
const flash = { duration: 1200, iterations: 1 };

interface Pinned extends Box {
  readonly one: Drawn;
  readonly pin: HTMLElement;
}
function boxOfPin(pin: HTMLElement, { x, y }: Point, isBesideHandle: boolean): Box {
  const { offsetWidth: width, offsetHeight: height } = pin;
  const aside = isBesideHandle ? width + besideHandle : width * pinOutside;
  const inWindow = (at: number, size: number, room: number): number =>
    Math.max(fromEdge, Math.min(at - aside, room - size - fromEdge));
  return { x: inWindow(x, width, innerWidth), y: inWindow(y, height, innerHeight), width, height };
}

const stepsAcross = 8;
const pointsIn = ({ x, y, width, height }: Box): readonly Point[] =>
  Array.from({ length: (stepsAcross + 1) ** 2 }, (_, at) => ({
    x: x + ((at % (stepsAcross + 1)) / stepsAcross) * width,
    y: y + (Math.floor(at / (stepsAcross + 1)) / stepsAcross) * height,
  }));
const thingOfMark = ({ comment, target }: Mark): ContextThing | undefined =>
  comment === undefined ? undefined : { about: "mark", id: comment, target: target.id };

export function markLayer({
  host,
  finder,
  tell,
  changed,
  moved,
  frameMoved,
  pageChanged,
  numbered,
  opened,
}: Given) {
  const node = make("div", { class: "marks", "aria-hidden": "true" });
  let drawn: readonly Drawn[] = [];
  let shown = "";
  let told = "";
  let toldNumbers = "[]";
  let toldMoved = "[]";
  let frame: Element | undefined;
  let frameWas = "";
  let wanted: string | undefined;
  let later: ReturnType<typeof setTimeout> | undefined;
  const following = follow(() => {
    handles.settle();
    place();
    pageChanged();
  });
  const handles = openHandles({ drawn: place, changed });

  function draw(one: Drawn, now: Look | undefined): readonly Pinned[] {
    const { mark, drawing, pin } = one;
    const carried = now && handles.nowOf(mark.target.id);
    const pinned = carried ? pinOf(rectAround(carried.points)) : now?.pin;
    const isDrawn =
      !mark.isOnlyFollowed &&
      ((now?.state === "shown" && !mark.isHidden) ||
        (now !== undefined && wanted === mark.target.id));
    drawing.draw(now && isDrawn ? pathShown(now, carried) : "");
    drawing.node.classList.toggle("words", now?.isWords ?? false);
    pin?.toggleAttribute("hidden", !isDrawn);
    return pin && pinned && isDrawn
      ? [{ one, pin, ...boxOfPin(pin, pinned, handles.has(mark.target.id)) }]
      : [];
  }
  function putPins(all: readonly Pinned[]): ReadonlyMap<Drawn, Box> {
    const numberOf = ({ one }: Pinned): number => one.mark.number ?? 0;
    const inOrder = all.toSorted((one, other) => numberOf(one) - numberOf(other));
    const room = { width: innerWidth - fromEdge, height: innerHeight - fromEdge };
    return new Map(
      movedApart(inOrder, room, betweenPins).map(({ one, pin, x, y, width, height }) => {
        pin.style.left = `${x}px`;
        pin.style.top = `${y}px`;
        return [one, { x, y, width, height }];
      }),
    );
  }
  function showHandles(looks: readonly (readonly [Drawn, Look | undefined])[]): void {
    handles.show(
      looks.flatMap(([{ mark }, now]) => {
        const { state, drawing } = now ?? {};
        const isBox = drawing?.kind === "rectangle" || drawing?.kind === "ellipse";
        const { id } = mark.target;
        const { comment } = mark;
        const isSeen = comment !== undefined && !mark.isHidden && state === "shown";
        return now && mark.isBeingWritten && isSeen && isBox
          ? [{ id, drawing, comment, path: pathShown(now, handles.nowOf(id)) }]
          : [];
      }),
    );
  }
  function look({ mark }: Drawn): Look | undefined {
    const now = lookAt(mark, finder, host);
    return now?.state === "shown" && now.things.some((one) => one.every(following.isOutside))
      ? { ...now, state: "hidden" }
      : now;
  }
  function tellMoved(
    looks: readonly (readonly [Drawn, Look | undefined])[],
    numbers: ReadonlyMap<Drawn, Box>,
  ): void {
    const now = looks.flatMap(([one, look]) => {
      const { target, isFollowed, isOnlyFollowed } = one.mark;
      const number = numbers.get(one);
      return isFollowed && look?.path
        ? [
            {
              target: target.id,
              ...whereIs(isOnlyFollowed ? seenOf(look) : look),
              ...(number && { number }),
            },
          ]
        : [];
    });
    const next = JSON.stringify(now);
    if (next !== toldMoved) {
      toldMoved = next;
      moved(now);
    }
    const frameIs = frame ? JSON.stringify(frame.getBoundingClientRect()) : "";
    if (frameIs !== frameWas) {
      frameWas = frameIs;
      frameMoved();
    }
  }
  function tellNumbers(all: ReadonlyMap<Drawn, Box>): void {
    const onPage = [...all].filter(([{ mark }]) => !ownKindOf(mark.target)).map(([, box]) => box);
    const next = JSON.stringify(onPage);
    if (next !== toldNumbers) {
      toldNumbers = next;
      numbered(onPage);
    }
  }
  function placeAnew(): void {
    finder.pageChanged();
    place();
  }
  function numberAt({ x, y }: Point): Drawn | undefined {
    const root = node.getRootNode();
    const first = root instanceof ShadowRoot ? root.elementFromPoint(x, y) : null;
    return drawn.find(({ pin }) => pin && pin === first);
  }
  function place(): void {
    if (following.takeNews()) {
      finder.pageChanged();
    }
    const looks = drawn.map((one) => [one, look(one)] as const);
    showHandles(looks);
    const pinned = looks.flatMap(([one, now]) => draw(one, now));
    const wait = finder.waits();
    if (wait !== undefined) {
      clearTimeout(later);
      later = setTimeout(place, wait);
    }
    const numbers = putPins(pinned);
    tellMoved(looks, numbers);
    tellNumbers(numbers);
    following.also([
      ...looks.flatMap(([, now]) => now?.things.flat() ?? []),
      ...(frame ? [frame] : []),
    ]);
    const places = Object.fromEntries(
      looks.map(([{ mark }, now]) => [mark.target.id, now?.state ?? "gone"]),
    );
    const next = JSON.stringify(places);
    if (next !== told) {
      told = next;
      tell(places);
    }
  }

  return {
    node,
    handles,
    commentAt: (point: Point): string | undefined => numberAt(point)?.mark.comment,
    thingsAt(point: Point): readonly ContextThing[] {
      const { pin } = numberAt(point) ?? {};
      const points = pin ? pointsIn(boxOf(pin)) : [point];
      const isHit = ({ mark, drawing }: Drawn): boolean =>
        points.some(drawing.isNear) ||
        ((mark.isBeingWritten || drawing.node.classList.contains("words")) &&
          drawing.isAround(point));
      return drawn
        .toReversed()
        .filter(isHit)
        .toSorted(
          (one, other) => Number(other.mark.isBeingWritten) - Number(one.mark.isBeingWritten),
        )
        .flatMap(({ mark }) => thingOfMark(mark) ?? []);
    },
    beingWritten(target: string): ContextThing | undefined {
      const one = drawn.find(({ mark }) => mark.isBeingWritten && mark.target.id === target);
      return one && thingOfMark(one.mark);
    },
    show(marks: readonly Mark[], frameNow: Element | undefined): void {
      const next = JSON.stringify(marks);
      if (next === shown && frameNow === frame) {
        return;
      }
      shown = next;
      handles.settle();
      frame = frameNow;
      drawn = marks.map((mark) => {
        const { comment, number, label, status, target } = mark;
        const kind = [
          ...(ownKindOf(target) ? [" on-tool"] : []),
          ...(mark.isFollowed ? [" is-open"] : []),
        ].join("");
        const drawing = line(`mark${kind}`);
        drawing.node.dataset.status = status;
        return {
          mark,
          drawing,
          ...(comment !== undefined &&
            number !== undefined && {
              pin: make(
                "b",
                {
                  class: `badge pin number${kind}${mark.hasUnread ? " has-unread" : ""}`,
                  "data-status": status,
                  ...contextMenuOf("mark", comment, target.id),
                  onclick: () => opened(comment),
                },
                String(number),
              ),
            }),
          ...(label !== undefined && {
            pin: make("b", { class: `badge pin tag${kind}`, "data-status": status }, label),
          }),
        };
      });
      node.replaceChildren(
        ...drawn.map(({ drawing }) => drawing.node),
        ...drawn.flatMap(({ pin }) => pin ?? []),
      );
      placeAnew();
    },
    tellMovedAgain(): void {
      toldMoved = "[]";
      place();
    },
    placeAgain: place,
    async goTo(id: string, { letSee, withoutFlash = false }: Seeing): Promise<void> {
      const one = drawn.find(({ mark }) => mark.target.id === id);
      const found = one && finder.place(one.mark.target);
      if (!one || !found) {
        return;
      }
      await goTo(found);
      if (withoutFlash) {
        placeAnew();
        return;
      }
      wanted = id;
      placeAnew();
      const now = look(one);
      letSee(now && whereIs(now).box);
      const { finished } = one.drawing.node.animate({ opacity: [1, 0.2, 1, 0.2, 1] }, flash);
      await finished.catch(() => undefined);
      if (wanted === id) {
        wanted = undefined;
        letSee(undefined);
        placeAnew();
      }
    },
    stop(): void {
      clearTimeout(later);
      following.stop();
    },
  };
}
