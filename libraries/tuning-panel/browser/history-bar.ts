import { clamp, make, quietButton, say, thumbwheel } from "@melodic-software/design-system";
import type { ValueBook } from "@melodic-software/tuning-values/value-store.ts";

import type { PanelPiece } from "./panel-types.ts";
import { word } from "./strings.ts";

interface HistoryBar extends PanelPiece {
  goBy(steps: number): void;
  dispose(): void;
}

/** Every change is one rib on a thumbwheel. Turning it goes back and forth through them. */
export function historyBar(book: ValueBook, touched: (subject: string) => void): HistoryBar {
  let turned = 0;
  const go = (place: number): void => {
    const subject = book.goTo(place);
    if (subject) {
      touched(subject);
    }
  };
  const goBy = (steps: number): void => go(book.history.place + steps);
  const undo = quietButton({ words: "", icon: "undo" }, () => goBy(-1));
  const redo = quietButton({ words: "", icon: "redo", name: word("history.redo") }, () => goBy(1));
  const undoWords = make("span", { class: "history-undone" });
  undo.append(undoWords);
  undo.classList.add("history-undo");
  redo.classList.add("history-redo");
  undo.title = word("key.control", { key: "Z" });
  const past = thumbwheel({
    name: word("history.title"),
    ribsAcross: 22,
    keys: { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -1e6, End: 1e6 },
    look: "small",
    turn(ribs) {
      const { place, count } = book.history;
      turned = clamp(turned + ribs, -place, count - place);
      const whole = Math.trunc(turned);
      turned -= whole;
      if (whole === 0) {
        show();
      } else {
        go(place + whole);
      }
    },
    settle() {
      turned = 0;
      show();
    },
  });
  const where = make("span", { class: "figures" });
  const turn = make("div", { class: "history-turn" }, word("history.title"), past.node, where);
  const node = make("div", { class: "history" }, undo, redo, turn);

  function show(): void {
    const { place, count, last, next } = book.history;
    node.hidden = count === 0;
    undo.disabled = place === 0;
    redo.disabled = place === count;
    say(
      undoWords,
      place === 0 ? word("history.atStart") : word("history.undoOne", { change: last }),
    );
    say(where, word("history.place", { place, count }));
    redo.title = next ? word("history.redoOne", { change: next }) : word("history.nothingToRedo");
    past.show({
      place: place + turned,
      first: 0,
      last: count,
      words: last || word("history.theStart"),
      marks: [{ at: 0, words: word("history.start") }],
    });
  }
  return { node, show, goBy, dispose: () => past.dispose() };
}
