import { button, make, quietButton, say } from "@melodic-software/design-system";
import { sentencesOf } from "@melodic-software/localization";

import type { Round } from "./session.ts";
import { roundWords, word } from "./strings.ts";

const askedInWords: Readonly<Record<number, Parameters<typeof word>[0]>> = {
  1: "asked.one",
  2: "asked.both",
};
const everyoneWords = (count: number): string =>
  word(askedInWords[count] ?? "asked.all", { count });

/** The words of the brief: their beginning in one line, all of them where there is room, and a sheet to read them on. */
export function askedFor() {
  const start = make("span", { class: "asked-start" });
  const title = make("h2", { class: "title" });
  const words = make("div", { class: "asked-words" });
  const whole = make("p", { class: "asked-whole", hidden: true });
  const close = button(
    { words: word("controls.close"), shortcut: word("key.escape") },
    () => sheet.close(),
    "small",
  );
  const sheet = make(
    "dialog",
    { class: "sheet asked-sheet", "aria-label": word("asked.title") },
    make("header", {}, title, close),
    words,
  );
  sheet.addEventListener("click", ({ target }) => {
    if (target === sheet) {
      sheet.close();
    }
  });
  const open = (): void => sheet.showModal();
  const line = quietButton({ words: word("asked.readAll"), shortcut: "R", class: "asked" }, open);
  line.prepend(start);
  return {
    line,
    whole,
    sheet,
    open,
    show(round: Round): void {
      say(start, word("asked.start", { words: round.words }));
      whole.replaceChildren(make("b", {}, everyoneWords(round.pictures.length)), round.words);
      say(title, word("asked.titleOf", { round: roundWords(round) }));
      const { missing: count } = round;
      const lacking = word(count === 1 ? "asked.missingOne" : "asked.missingMany", { count });
      const sentences = [...sentencesOf(round.words), ...(count > 0 ? [lacking] : [])];
      words.replaceChildren(...sentences.map((sentence) => make("p", {}, sentence)));
    },
  };
}
