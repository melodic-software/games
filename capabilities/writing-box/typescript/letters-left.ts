import { make, say } from "@melodic-software/screen-parts";

import { word } from "./words/own.ts";

const shownFrom = 200;

/** Says how many letters are left once there are few, and by how many it is too long. */
export function countLetters(field: HTMLTextAreaElement, most: number) {
  const node = make("p", { class: "letters-left", role: "status" });
  const left = (): number => most - field.value.trim().length;
  const wordsFor = (count: number): string => {
    if (count < 0) {
      return word("letters.over", { most, count: -count });
    }
    return count <= shownFrom ? word("letters.left", { count }) : "";
  };
  function draw(): void {
    const count = left();
    say(node, wordsFor(count));
    node.classList.toggle("over", count < 0);
  }
  field.addEventListener("input", draw);
  return { node, draw, isOver: (): boolean => left() < 0 };
}
