import { make } from "@melodic-software/design-system";

import type { MovedMark, Places } from "../../core/contracts.ts";
import { type Point, pathOfDrawing } from "../../core/shapes.ts";
import { follow } from "./follow.ts";
import { goTo } from "./go-to.ts";
import { type Handled, openHandles } from "./handles.ts";
import { type Line, line } from "./line.ts";
import { type Look, lookAt, type Marked, pinOf, rectAround, whereIs } from "./look-at.ts";
import type { Finder } from "./resolve.ts";

export interface Mark extends Marked {
  readonly number?: number;
  readonly status: string;
  readonly isInEditor: boolean;
  readonly isBeingWritten: boolean;
  readonly isHidden: boolean;
}
interface Given {
  readonly host: HTMLElement;
  readonly finder: Finder;
  readonly tell: (places: Places) => void;
  readonly changed: (next: Handled) => void;
  readonly moved: (marks: readonly MovedMark[]) => void;
  readonly frameMoved: () => void;
}
interface Drawn {
  readonly mark: Mark;
  readonly drawing: Line;
  readonly pin?: HTMLElement;
}
const pathShown = (now: Look, carried: Handled["drawing"] | undefined): string =>
  carried ? pathOfDrawing(carried) : now.path;
const fromEdge = 2;
const besideHandle = 6;
const pinOutside = 0.6;
const flash = { duration: 1200, iterations: 1 };

function putPin(pin: HTMLElement, { x, y }: Point, isBesideHandle: boolean): void {
  const { offsetWidth: size } = pin;
  const aside = isBesideHandle ? size + besideHandle : size * pinOutside;
  const inWindow = (at: number, room: number): number =>
    Math.max(fromEdge, Math.min(at - aside, room - size - fromEdge));
  pin.style.left = `${inWindow(x, innerWidth)}px`;
  pin.style.top = `${inWindow(y, innerHeight)}px`;
}

export function markLayer({ host, finder, tell, changed, moved, frameMoved }: Given) {
  const node = make("div", { class: "marks", "aria-hidden": "true" });
  let drawn: readonly Drawn[] = [];
  let shown = "";
  let told = "";
  let toldMoved = "[]";
  let frame: Element | undefined;
  let frameWas = "";
  let wanted: string | undefined;
  const following = follow((hasNewWords) => {
    handles.settle();
    place(hasNewWords);
  });
  const handles = openHandles({ drawn: () => place(false), changed });

  function draw({ mark, drawing, pin }: Drawn, now: Look | undefined): void {
    const carried = now && handles.nowOf(mark.target.id);
    const pinned = carried ? pinOf(rectAround(carried.points)) : now?.pin;
    const isDrawn =
      (now?.state === "shown" && !mark.isHidden) ||
      (now !== undefined && wanted === mark.target.id);
    drawing.draw(isDrawn ? pathShown(now, carried) : "");
    drawing.node.classList.toggle("words", now?.isWords ?? false);
    if (pin) {
      pin.hidden = !isDrawn;
      if (pinned && isDrawn) {
        putPin(pin, pinned, handles.has(mark.target.id));
      }
    }
  }
  function showHandles(looks: readonly (readonly [Drawn, Look | undefined])[]): void {
    handles.show(
      looks.flatMap(([{ mark }, now]) => {
        const { state, drawing } = now ?? {};
        const isBox = drawing?.kind === "rectangle" || drawing?.kind === "ellipse";
        const { id } = mark.target;
        return now && mark.isBeingWritten && state === "shown" && isBox
          ? [{ id, drawing, path: pathShown(now, handles.nowOf(id)) }]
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
  function tellMoved(looks: readonly (readonly [Drawn, Look | undefined])[]): void {
    const now = looks.flatMap(([{ mark }, look]) =>
      mark.isInEditor && look?.path ? [{ target: mark.target.id, ...whereIs(look) }] : [],
    );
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
  function place(hasNewWords: boolean): void {
    if (hasNewWords) {
      finder.forgetWords();
    }
    const looks = drawn.map((one) => [one, look(one)] as const);
    showHandles(looks);
    for (const [one, now] of looks) {
      draw(one, now);
    }
    tellMoved(looks);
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
    show(marks: readonly Mark[], frameNow: Element | undefined): void {
      const next = JSON.stringify(marks);
      if (next === shown && frameNow === frame) {
        return;
      }
      shown = next;
      handles.settle();
      frame = frameNow;
      drawn = marks.map((mark) => ({
        mark,
        drawing: line(`mark ${mark.status}`),
        ...(mark.number !== undefined && {
          pin: make("b", { class: `pin number ${mark.status}` }, String(mark.number)),
        }),
      }));
      node.replaceChildren(
        ...drawn.map(({ drawing }) => drawing.node),
        ...drawn.flatMap(({ pin }) => pin ?? []),
      );
      place(true);
    },
    tellMovedAgain(): void {
      toldMoved = "[]";
      place(false);
    },
    async goTo(id: string): Promise<void> {
      const one = drawn.find(({ mark }) => mark.target.id === id);
      const found = one && finder.place(one.mark.target);
      if (!one || !found) {
        return;
      }
      await goTo(found);
      wanted = id;
      place(true);
      const { finished } = one.drawing.node.animate({ opacity: [1, 0.2, 1, 0.2, 1] }, flash);
      await finished.catch(() => undefined);
      if (wanted === id) {
        wanted = undefined;
        place(true);
      }
    },
    stop: following.stop,
  };
}
