import { button, make, say, setLatched, unitOf } from "@melodic-software/design-system";

import { type Meaning, meanings, type Spot } from "../../core/answer.ts";
import type { Wall } from "../media/image-viewer.ts";
import { timeOf } from "../media/media-player.ts";
import { middleSpot, shareOf } from "../media/piece.ts";
import { closeLook } from "../media/zoomed-image.ts";
import { word } from "../strings.ts";

const nearInUnits = 70;

interface Given {
  readonly wall: Wall;
  readonly panel: HTMLElement;
  readonly write: (id: number, words: string) => void;
  readonly mean: (id: number, meaning: Meaning) => void;
  readonly remove: (id: number) => void;
  readonly turned: (id: number) => void;
}

function coverPanel(card: HTMLElement, panel: HTMLElement): void {
  const { left, top, width, bottom } = panel.getBoundingClientRect();
  const seen = panel.parentElement?.getBoundingClientRect();
  const from = Math.max(top, seen?.top ?? top);
  const to = Math.min(bottom, seen?.bottom ?? bottom);
  Object.assign(card.style, {
    left: `${left}px`,
    top: `${from}px`,
    width: `${width}px`,
    height: `${Math.max(0, to - from)}px`,
  });
}

/** Numbered pins on the pictures, and the card where a person says what is meant. */
export function openSpots({ wall, panel, write, mean, remove, turned }: Given) {
  const pins = make("div", { class: "pins" });
  let notes: readonly Spot[] = [];
  let open: number | undefined;
  const number = make("b", { class: "badge pin-number" });
  const where = make("p", { class: "pin-where" });
  const near = closeLook("div", "pin-near");
  near.node.append(make("i"));
  const field = make("textarea", {
    class: "field",
    "aria-label": word("spot.words"),
    placeholder: word("spot.ask"),
  });
  const withOpen = (act: (id: number) => void) => (): void => {
    if (open !== undefined) {
      act(open);
    }
  };
  const meaningKeys = meanings.map((meaning) => ({
    meaning,
    node: button(
      { words: word(`spot.${meaning}`) },
      withOpen((id) => mean(id, meaning)),
      "small",
      "latch",
    ),
  }));
  const then = make("p", { class: "pin-then", role: "status" });
  const card = make(
    "section",
    { class: "pin-card answer panel takes-hands", "aria-label": word("spot.name"), hidden: true },
    make("header", {}, number, make("h2", { class: "title" }, word("spot.title")), where),
    make("div", { class: "pin-said" }, near.node, make("span", { class: "field-area" }, field)),
    make("div", { class: "pin-means" }, ...meaningKeys.map(({ node }) => node), then),
    make(
      "footer",
      {},
      button({ words: word("spot.remove") }, withOpen(remove), "small"),
      button({ words: word("spot.done"), shortcut: word("key.esc") }, () => turn(undefined), "go"),
    ),
  );
  field.addEventListener(
    "input",
    withOpen((id) => write(id, field.value)),
  );
  field.addEventListener("keydown", (event) => {
    if (event.key === "Escape" || (event.key === "Enter" && event.ctrlKey)) {
      event.preventDefault();
      event.stopPropagation();
      turn(undefined);
    }
  });

  function pinOf({ id, file, point, seconds, means }: Spot, index: number): HTMLElement[] {
    const place = wall.placeOf(file, point);
    if (!place) {
      return [];
    }
    const pin = make(
      "button",
      {
        type: "button",
        class: "badge pin takes-hands",
        "data-means": means ?? "",
        "aria-label": word("spot.number", { number: index + 1 }),
        "aria-pressed": String(id === open),
        onclick: () => {
          wall.goTo(file, seconds ?? 0);
          turn(id);
        },
      },
      make("span", {}, String(index + 1)),
    );
    pin.style.translate = `${place.x}px ${place.y}px`;
    return [pin];
  }
  function lookNear({ file, point, seconds }: Spot): void {
    const show = wall.showOf(file);
    const hasPicture = near.show({
      show,
      spot: show ? shareOf(point, show.piece) : middleSpot,
      wide: nearInUnits * unitOf(card),
    });
    near.node.classList.toggle("a-time", !hasPicture);
    near.node.dataset["time"] =
      seconds === undefined ? "" : word("spot.at", { time: timeOf(seconds) });
  }
  function showCard(note: Spot): void {
    const { shows, seconds, means } = note;
    say(number, String(notes.indexOf(note) + 1));
    say(
      where,
      seconds === undefined
        ? word("spot.in", { shows })
        : word("spot.inAt", { shows, time: timeOf(seconds) }),
    );
    for (const { meaning, node } of meaningKeys) {
      setLatched(node, means === meaning);
    }
    say(then, word(means ? `spot.${means}.follows` : "spot.noMeaning"));
    lookNear(note);
    coverPanel(card, panel);
  }
  function lay(): void {
    pins.replaceChildren(...notes.flatMap(pinOf));
    const note = notes.find(({ id }) => id === open);
    card.hidden = !note;
    if (note) {
      showCard(note);
    }
  }
  function turn(id: number | undefined): void {
    const before = open;
    open = id;
    field.value = notes.find((note) => note.id === id)?.words ?? "";
    lay();
    if (id === undefined) {
      field.blur();
    } else {
      panel.scrollIntoView({ block: "nearest" });
      field.focus({ preventScroll: true });
    }
    if (before !== undefined && before !== id) {
      turned(before);
    }
  }
  return {
    nodes: [pins, card],
    get isOpen() {
      return open !== undefined;
    },
    lay,
    turn,
    show(next: readonly Spot[]): void {
      notes = next;
      if (open !== undefined && !notes.some(({ id }) => id === open)) {
        open = undefined;
        field.blur();
      }
      lay();
    },
  };
}
