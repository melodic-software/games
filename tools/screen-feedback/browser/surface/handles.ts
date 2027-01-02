import { icon, make } from "@melodic-software/design-system";

import { boxAround, type Drawing, distance, type Point } from "../../core/shapes.ts";
import { changedBox, type Grip, grips } from "../../core/sides.ts";
import { contextMenuOf } from "../context-menu-of.ts";
import { arrows } from "../keys.ts";
import { word } from "../strings.ts";
import { type Line, line } from "./line.ts";

const [nudge, farNudge] = [1, 10];
const least = 4;

export interface Handled {
  readonly id: string;
  readonly drawing: Drawing;
}
interface Given {
  readonly drawn: () => void;
  readonly changed: (next: Handled) => void;
}
interface Handles {
  readonly node: HTMLElement;
  readonly outline: Line;
  readonly keys: ReadonlyMap<Grip, HTMLButtonElement>;
}
interface Carried extends Handled {
  readonly grip: Grip;
  readonly start: Drawing;
  readonly from: Point;
  readonly to: Point;
  readonly isByClicks: boolean;
}

const places: Readonly<Record<Grip, readonly [number, number]>> = {
  whole: [0.5, 0],
  "top-left": [0, 0],
  "top-right": [1, 0],
  "bottom-right": [1, 1],
  "bottom-left": [0, 1],
};
const isGrip = (name: string | undefined): name is Grip => name !== undefined && name in places;

export function openHandles({ drawn, changed }: Given) {
  const sheet = make("div", { class: "carrying takes-hands", hidden: true });
  const node = make("div", { class: "handles" }, sheet);
  const all = new Map<string, Handles>();
  let known: readonly Handled[] = [];
  let carried: Carried | undefined;
  let passed: Handled | undefined;
  let isShiftHeld = false;

  function open(id: string): Handles {
    const outline = line("outline");
    outline.node.dataset.grip = "whole";
    const keys = new Map(
      (["whole", ...grips] as const).map((grip) => [
        grip,
        make(
          "button",
          {
            type: "button",
            class: `handle ${grip}`,
            tabIndex: grip === "whole" || grip === "bottom-right" ? 0 : -1,
            "aria-label": word(grip === "whole" ? "mark.move" : "mark.resize"),
            title: word(grip === "whole" ? "mark.move" : "mark.resize"),
          },
          grip === "whole" ? icon("move") : undefined,
        ),
      ]),
    );
    for (const [grip, key] of keys) {
      key.dataset.grip = grip;
    }
    const group = make(
      "div",
      { role: "group", ...contextMenuOf("mark", "", id) },
      outline.node,
      ...keys.values(),
    );
    group.dataset.mark = id;
    node.append(group);
    return { node: group, outline, keys };
  }
  function put({ outline, keys }: Handles, drawing: Drawing, path: string): void {
    outline.draw(path);
    const { x, y, width, height } = boxAround(drawing.points);
    for (const [grip, { style }] of keys) {
      const [across, down] = places[grip];
      style.left = `${x + across * width}px`;
      style.top = `${y + down * height}px`;
    }
  }
  const nowOf = (id: string): Drawing | undefined =>
    [carried, passed, ...known].find((one) => one?.id === id)?.drawing;

  function carry(to: Point): void {
    if (!carried) {
      return;
    }
    const { grip, start, from } = carried;
    const points = changedBox(boxAround(start.points), {
      grip,
      by: { x: to.x - from.x, y: to.y - from.y },
      isInProportion: isShiftHeld && !sheet.hidden,
      room: { width: innerWidth - 1, height: innerHeight - 1 },
    });
    carried = { ...carried, to, drawing: { kind: start.kind, points } };
    drawn();
  }
  function take(handle: Element | null, from: Point): void {
    const id = handle?.closest<HTMLElement>("[data-mark]")?.dataset.mark ?? "";
    const { grip } = (handle?.closest<HTMLElement>("[data-grip]") ?? node).dataset;
    const start = nowOf(id);
    if (start && isGrip(grip)) {
      carried = { id, grip, start, drawing: start, from, to: from, isByClicks: false };
    }
  }
  function letGo(isToKeep: boolean): boolean {
    const last = carried;
    carried = undefined;
    sheet.hidden = true;
    if (!last) {
      return false;
    }
    const { id, drawing, from, to } = last;
    const { width, height } = boxAround(drawing.points);
    if (isToKeep && distance(from, to) > 0 && Math.max(width, height) >= least) {
      passed = { id, drawing };
      changed(passed);
    }
    drawn();
    return true;
  }

  const pointOf = ({ clientX, clientY }: PointerEvent): Point => ({ x: clientX, y: clientY });
  node.addEventListener("pointerdown", (event) => {
    if (event.isPrimary && event.button === 0 && !carried && event.target instanceof Element) {
      take(event.target, pointOf(event));
      sheet.hidden = !carried;
      event.target.setPointerCapture(event.pointerId);
    }
  });
  node.addEventListener("mousedown", (event) => event.preventDefault());
  node.addEventListener("pointermove", (event) => {
    isShiftHeld = event.shiftKey;
    carry(pointOf(event));
  });
  node.addEventListener("pointerup", (event) => {
    isShiftHeld = event.shiftKey;
    if (carried && !carried.isByClicks && distance(carried.from, pointOf(event)) < least) {
      carried = { ...carried, isByClicks: true };
    } else {
      carry(pointOf(event));
      letGo(true);
    }
  });
  node.addEventListener("pointercancel", () => letGo(false));
  node.addEventListener("keydown", (event) => {
    const [right, down] = arrows[event.key] ?? [0, 0];
    if (right === 0 && down === 0) {
      return;
    }
    event.preventDefault();
    if (!carried && event.target instanceof Element) {
      take(event.target, { x: 0, y: 0 });
    }
    const far = event.shiftKey ? farNudge : nudge;
    const { x, y } = carried?.to ?? { x: 0, y: 0 };
    carry({ x: x + right * far, y: y + down * far });
  });
  node.addEventListener("keyup", ({ key }) => key in arrows && letGo(true));
  node.addEventListener("focusout", () => sheet.hidden && letGo(true));

  return {
    node,
    nowOf: (id: string): Drawing | undefined =>
      carried?.id === id || passed?.id === id ? nowOf(id) : undefined,
    has: (id: string): boolean => all.has(id),
    letGo: (): void => void letGo(false),
    settle(): void {
      passed = undefined;
    },
    show(marks: readonly (Handled & { readonly comment: string; readonly path: string })[]): void {
      known = marks;
      if (carried && !marks.some(({ id }) => id === carried?.id)) {
        letGo(false);
      }
      for (const [id, { node: gone }] of all) {
        if (!marks.some((mark) => mark.id === id)) {
          gone.remove();
          all.delete(id);
        }
      }
      for (const { id, comment, drawing, path } of marks) {
        const one = all.getOrInsertComputed(id, open);
        one.node.dataset.contextId = comment;
        put(one, nowOf(id) ?? drawing, path);
      }
    },
    noteKey({ shiftKey, key, type }: KeyboardEvent): boolean {
      if (!carried) {
        return false;
      }
      if (shiftKey !== isShiftHeld) {
        isShiftHeld = shiftKey;
        carry(carried.to);
      }
      return key === "Escape" && type === "keydown" && letGo(false);
    },
  };
}
