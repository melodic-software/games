import { make } from "@melodic-software/design-system";

import type { MovedMark, Places } from "../../core/contracts.ts";
import { ownKindOf } from "../../core/own-targets.ts";
import { follow } from "./follow.ts";
import { goTo } from "./go-to.ts";
import { type Line, line } from "./line.ts";
import { type Look, lookAt, type Marked, whereIs } from "./look-at.ts";
import type { Finder } from "./resolve.ts";
import { boxOfWords } from "./things.ts";

export interface Mark extends Marked {
  readonly number?: number;
  readonly status: string;
  /** Something of the tool stands beside it: the editor or a callout. */
  readonly isFollowed: boolean;
}
/** Not drawn. It only says where the thing is that a callout points to. */
export const calloutMark = "of-callout";
interface Given {
  readonly host: HTMLElement;
  readonly finder: Finder;
  readonly tell: (places: Places) => void;
  readonly moved: (marks: readonly MovedMark[]) => void;
  readonly frameMoved: () => void;
  // Why: what lies beneath a card can change while its thing stays where it is.
  readonly changed: () => void;
}
interface Drawn {
  readonly mark: Mark;
  readonly drawing: Line;
  readonly pin?: HTMLElement;
}
const fromEdge = 8;
// Why: beside the words there is room for a card, where their element goes on to the end of the page.
const seenOf = ({ isWords, box, elements: [element] }: Look): Pick<Look, "box"> => ({
  box: isWords || !element ? box : boxOfWords(element),
});
const flash = { duration: 1200, iterations: 1 };

/** Shows all marks of this document, and keeps them at their places. */
export function markLayer({ host, finder, tell, moved, frameMoved, changed }: Given) {
  const node = make("div", { class: "marks", "aria-hidden": "true" });
  let drawn: readonly Drawn[] = [];
  let shown = "";
  let told = "";
  let toldMoved = "[]";
  let frame: Element | undefined;
  let frameWas = "";
  let wanted: string | undefined;
  let later: ReturnType<typeof setTimeout> | undefined;
  const following = follow((isNew) => {
    place(isNew);
    changed();
  });

  function draw({ mark, drawing, pin }: Drawn, now: Look | undefined): void {
    // Why: the person asked for this one, so it shows even through what covers it.
    const isDrawn = now?.state === "shown" || (now !== undefined && wanted === mark.target.id);
    drawing.draw(isDrawn ? now.path : "");
    drawing.node.classList.toggle("words", now?.isWords ?? false);
    if (pin) {
      pin.hidden = !isDrawn;
      if (isDrawn) {
        pin.style.left = `${Math.max(now.pin.x, fromEdge)}px`;
        pin.style.top = `${Math.max(now.pin.y, fromEdge)}px`;
      }
    }
  }
  function look({ mark }: Drawn): Look | undefined {
    const now = lookAt(mark, finder, host);
    return now?.state === "shown" && now.elements.some(following.isOutside)
      ? { ...now, state: "hidden" }
      : now;
  }
  function tellMoved(looks: readonly (readonly [Drawn, Look | undefined])[]): void {
    const now = looks.flatMap(([{ mark }, look]) =>
      mark.isFollowed && look?.path
        ? [
            {
              target: mark.target.id,
              ...whereIs(mark.status === calloutMark ? seenOf(look) : look),
            },
          ]
        : [],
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
  function place(isNew: boolean): void {
    if (isNew) {
      finder.pageChanged();
    }
    const looks = drawn.map((one) => [one, look(one)] as const);
    for (const [one, now] of looks) {
      draw(one, now);
    }
    const wait = finder.waits();
    if (wait !== undefined) {
      clearTimeout(later);
      later = setTimeout(() => place(false), wait);
    }
    tellMoved(looks);
    following.also([...looks.flatMap(([, now]) => now?.elements ?? []), ...(frame ? [frame] : [])]);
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
    show(marks: readonly Mark[], frameNow: Element | undefined): void {
      const next = JSON.stringify(marks);
      if (next === shown && frameNow === frame) {
        return;
      }
      shown = next;
      frame = frameNow;
      drawn = marks.map((mark) => {
        const kind = `${mark.status}${ownKindOf(mark.target) ? " on-tool" : ""}`;
        return {
          mark,
          drawing: line(`mark ${kind}`),
          ...(mark.number !== undefined && {
            pin: make("b", { class: `pin number ${kind}` }, String(mark.number)),
          }),
        };
      });
      node.replaceChildren(
        ...drawn.flatMap(({ drawing, pin }) => (pin ? [drawing.node, pin] : [drawing.node])),
      );
      place(true);
    },
    tellMovedAgain(): void {
      toldMoved = "[]";
      place(false);
    },
    placeAgain: (): void => place(false),
    async goTo(id: string): Promise<void> {
      const one = drawn.find(({ mark }) => mark.target.id === id);
      const found = one && finder.place(one.mark.target.source, one.mark.target.selector);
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
    stop(): void {
      clearTimeout(later);
      following.stop();
    },
  };
}
