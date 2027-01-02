import { button, make, softEnd } from "@melodic-software/design-system";
import { languageNow } from "@melodic-software/localization";

import { type DesignAnswer, optionIn, type Verdict, verdicts } from "../../core/answer.ts";
import { askedOptions, faceOf, type Plan, type PlannedQuestion } from "../../core/plan.ts";
import { verdictSign } from "../options/option-tile.ts";
import { smallPicture } from "../options/thumbnail.ts";
import { word } from "../strings.ts";

const mostPictures = 6;

const answersIn = (questions: readonly PlannedQuestion[], answer: DesignAnswer) =>
  askedOptions({ questions }).map(({ option, place }) => ({
    option,
    verdict: optionIn(answer, place)?.verdict,
  }));

/** One line for a question, with every answer: Yes to one, Almost to another, No to the third. */
export function sentenceFor(question: PlannedQuestion, answer: DesignAnswer): string {
  const list = new Intl.ListFormat(languageNow(), { type: "conjunction" });
  const answers = answersIn([question], answer);
  const sentences = verdicts.flatMap((verdict) => {
    const names = answers.filter((one) => one.verdict === verdict).map(({ option }) => option.name);
    return names.length > 0 ? [word(`ending.${verdict}`, { names: list.format(names) })] : [];
  });
  return sentences.join(" ") || word("ending.nothing");
}

/** What fills the last page: every Yes. Without one it is every Almost, and without that, all that was asked about. */
export function picturesOf(questions: readonly PlannedQuestion[], answer: DesignAnswer) {
  const all = answersIn(questions, answer);
  const said = (wanted: Verdict) => all.filter(({ verdict }) => verdict === wanted);
  const best = [said("yes"), said("almost"), all].find((some) => some.length > 0) ?? [];
  return best.slice(0, mostPictures);
}

export function endingOf(
  plan: Plan,
  answer: DesignAnswer,
  change: () => void,
): { readonly node: HTMLElement; readonly dispose: () => void } {
  const seen = picturesOf(plan.questions, answer);
  const hasMany = plan.questions.length > 1;
  const pictures = seen.map(({ option, verdict }) =>
    make(
      "figure",
      {},
      smallPicture(faceOf(option), { wide: seen.length > 1 ? "60vw" : "100vw" }),
      make("figcaption", {}, option.name, verdictSign(verdict)),
    ),
  );
  const lines = plan.questions.map((question) =>
    make(
      "p",
      {},
      hasMany ? `${question.question} ` : undefined,
      make("b", {}, sentenceFor(question, answer)),
    ),
  );
  const said = make("div", { class: "ending-lines" }, ...lines);
  const dispose = softEnd(said);
  const node = make(
    "main",
    { class: "ending takes-hands" },
    make("div", { class: "ending-pictures", "data-count": String(seen.length) }, ...pictures),
    make(
      "section",
      { class: "ending-words panel" },
      make(
        "div",
        {},
        make("h1", {}, word("ending.title")),
        make(
          "p",
          { class: "ending-kept" },
          plan.isPractice
            ? make("span", { class: "is-practice" }, word("ending.practice"))
            : word("ending.saved"),
          ` ${word("ending.close")}`,
        ),
        said,
        make("p", {}, word("round.follows")),
      ),
      button({ words: word("ending.change") }, change),
    ),
  );
  return { node, dispose };
}
