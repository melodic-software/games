import type { AnsweredOption, Spot } from "../../core/answer.ts";
import { word } from "../strings.ts";

/** What was said at one spot, in one line. */
export const spokenAt = ({ means, words }: Pick<Spot, "means" | "words">): string =>
  [means ? word("spot.means", { meaning: word(`spot.${means}`) }) : "", words.trim()]
    .filter(Boolean)
    .join(" ");

/** All that was said about one option beside the verdict, each part in a line of its own. */
export function spokenIn({ words, keep, spots }: AnsweredOption): string {
  const lines = [
    words.trim(),
    keep.trim() ? word("result.keep", { words: keep.trim() }) : "",
    ...spots.map((spot, index) =>
      word("result.spot", { number: index + 1, words: spokenAt(spot) }),
    ),
  ];
  return lines.filter(Boolean).join("\n");
}
