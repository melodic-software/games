import { cap, make, reasonOf, say, setWords } from "@melodic-software/design-system";

import type { Trouble } from "./answer/save-answer.ts";
import { word } from "./strings.ts";

/** A line over the page that says why what was said is not saved, and what a person can do. */
export function openTroubleLine() {
  const words = make("span");
  const goOn = cap({ words: "" }, () => location.reload(), "small");
  const node = make(
    "p",
    { class: "trouble takes-hands", role: "alert", hidden: true },
    words,
    goOn,
  );
  return {
    node,
    show(trouble: Trouble | undefined, isPractice: boolean): void {
      node.hidden = trouble === undefined;
      goOn.hidden = trouble?.kind !== "taken over";
      if (trouble?.kind === "taken over") {
        const { reason, isKept } = trouble;
        const real = isKept ? "trouble.takenOver" : "trouble.takenOver.noRoom";
        say(words, word(isPractice ? "trouble.takenOver.practice" : real, { reason }));
        setWords(goOn, word(isPractice ? "trouble.goOnHere.practice" : "trouble.goOnHere"));
      } else if (trouble) {
        say(words, word("trouble.notSaved", { reason: reasonOf(trouble.error) }));
      }
    },
  };
}
