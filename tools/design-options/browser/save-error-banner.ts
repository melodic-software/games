import { cap, make, reasonOf, say, setWords } from "@melodic-software/design-system";

import type { Trouble } from "./answer/send-answers.ts";
import { word } from "./strings.ts";

interface Kind {
  readonly isPractice: boolean;
  readonly isBlind?: boolean;
  readonly isKept?: boolean;
}

function wordsFor(trouble: Trouble, { isPractice, isBlind = false, isKept = true }: Kind): string {
  if (trouble.kind === "unreachable") {
    return word("trouble.notSaved", { reason: reasonOf(trouble.error) });
  }
  if (trouble.kind === "blocked") {
    return trouble.reason;
  }
  if (isPractice) {
    return word("trouble.takenOver.practice", trouble);
  }
  if (isBlind) {
    return word("trouble.takenOver.blind", trouble);
  }
  return word(isKept ? "trouble.takenOver" : "trouble.takenOver.noRoom", trouble);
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
    show(trouble: Trouble | undefined, kind: Kind): void {
      node.hidden = trouble === undefined;
      goOn.hidden = trouble?.kind !== "taken over";
      setWords(goOn, word(kind.isPractice ? "trouble.goOnHere.practice" : "trouble.goOnHere"));
      if (trouble) {
        say(words, wordsFor(trouble, kind));
      }
    },
  };
}
