import { make, say } from "../screen/element.ts";

export interface CountBadge {
  readonly node: HTMLElement;
  /** Shows how many there are, or the words that say it. Of nothing it shows nothing. */
  show(count: number, words?: string): void;
}

/** A small round number beside a word, for what waits or is new. `--count` colors it. */
export function countBadge(): CountBadge {
  const node = make("span", { class: "count-badge", hidden: true });
  return {
    node,
    show(count, words = String(count)) {
      say(node, words);
      node.hidden = count === 0;
    },
  };
}
