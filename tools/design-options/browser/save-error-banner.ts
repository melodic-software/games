import { cap, make, reasonOf, say, setWords } from "@melodic-software/design-system";

import type { Trouble } from "./answer/send-answers.ts";
import { word } from "./strings.ts";

interface Kind {
  readonly isPractice: boolean;
  readonly isBlind?: boolean;
}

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
    show(trouble: Trouble | undefined, { isPractice, isBlind = false }: Kind): void {
      node.hidden = trouble === undefined;
      goOn.hidden = trouble === undefined || trouble.kind === "unreachable";
      setWords(goOn, word(isPractice ? "trouble.goOnHere.practice" : "trouble.goOnHere"));
      if (trouble?.kind === "taken over") {
        const real = isBlind ? "trouble.takenOver.blind" : "trouble.takenOver";
        say(words, word(isPractice ? "trouble.takenOver.practice" : real));
      } else if (trouble?.kind === "drawn anew") {
        say(words, word("trouble.drawnAnew"));
      } else if (trouble) {
        say(words, word("trouble.notSaved", { reason: reasonOf(trouble.error) }));
      }
    },
  };
}
