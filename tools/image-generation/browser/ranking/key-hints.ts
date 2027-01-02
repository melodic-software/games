import { make, say } from "@melodic-software/design-system";

import { hasFreeCorners, type Room } from "./arrange.ts";
import type { CommandName, Take } from "./keyboard-shortcuts.ts";
import { type openStage, spaceNow } from "./stage.ts";
import { numberKeys, word } from "./strings.ts";

const mostSingleKeys = 3;

const drawKey = (words: string): HTMLElement => make("kbd", {}, words);

/**
 * What each key does. It lies in the lower corners where the pictures leave them free, so that they
 * can stay as large as they are without it. Where they do not, it is a bar and takes room.
 */
export function openGuide(
  stage: ReturnType<typeof openStage>,
  counts: readonly number[],
  take: Take,
) {
  const rankKeys = make("span", { class: "row-keys" });
  const favoriteKey = drawKey("");
  const ranks = make("span");
  const rejects = make("span");
  const drawRow = (key: HTMLElement, does: HTMLElement): HTMLElement =>
    make("p", { class: "key-row" }, key, does);
  const drawButton = (key: string, words: HTMLElement, does: CommandName): HTMLElement =>
    make(
      "button",
      { type: "button", class: "key-row", onclick: () => take({ does }) },
      drawKey(key),
      words,
    );
  const sides = [
    make(
      "div",
      { class: "guide-side" },
      drawRow(rankKeys, ranks),
      drawButton("X", rejects, "none-left"),
    ),
    make(
      "div",
      { class: "guide-side lesser" },
      drawRow(
        make("span", { class: "row-keys" }, drawKey("L"), "+", favoriteKey),
        make("span", {}, word("guide.favorite")),
      ),
      drawButton(word("key.space"), make("span", {}, word("guide.skip")), "skip"),
      drawButton(word("key.backspace"), make("span", {}, word("guide.undo")), "undo"),
    ),
  ];
  const node = make("aside", { class: "guide", "data-form": "corners" }, ...sides);
  let corner: Room = { width: 0, height: 0 };
  let bar = 0;

  const isBarAt = (set: number, room: Room): boolean => {
    const arrangement = stage.arrangementIn(set, room);
    return !hasFreeCorners(counts[set] ?? 0, arrangement, { room, space: spaceNow(), corner });
  };
  const whole = (): Room => ({ width: innerWidth, height: stage.node.clientHeight });

  stage.node.append(node);
  return {
    measure(): void {
      say(ranks, word("guide.rank"));
      say(rejects, word("guide.reject"));
      node.dataset["form"] = "bar";
      bar = node.offsetHeight;
      node.dataset["form"] = "corners";
      corner = {
        width: Math.max(...sides.map(({ offsetWidth }) => offsetWidth)),
        height: Math.max(...sides.map(({ offsetHeight }) => offsetHeight)),
      };
    },
    roomFor(set: number, isShown: boolean): Room {
      const room = whole();
      const taken = isShown && isBarAt(set, room) ? bar : 0;
      return { width: room.width, height: room.height - taken };
    },
    show(set: number, isShown: boolean): void {
      const count = counts[set] ?? 0;
      const isAlone = count === 1;
      say(ranks, word(isAlone ? "guide.like" : "guide.rank"));
      say(rejects, word(isAlone ? "guide.dislike" : "guide.reject"));
      node.classList.toggle("away", !isShown);
      node.dataset["form"] = isBarAt(set, whole()) ? "bar" : "corners";
      favoriteKey.textContent = numberKeys(count);
      const keys = count > mostSingleKeys ? [numberKeys(count)] : ["1", "2", "3"].slice(0, count);
      rankKeys.replaceChildren(...keys.map(drawKey));
    },
  };
}
