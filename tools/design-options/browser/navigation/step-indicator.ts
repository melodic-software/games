import { make } from "@melodic-software/design-system";

import type { DesignAnswer } from "../../core/answer.ts";
import { progressIn } from "../../core/navigation.ts";
import type { Plan } from "../../core/plan.ts";
import { word } from "../strings.ts";

/** One bar for each question, however many there are. It fills as the question is answered. */
export function openSteps({ questions }: Plan, go: (question: string) => void) {
  const steps = questions.map((question) => ({
    question,
    node: make(
      "button",
      { type: "button", class: "step", onclick: () => go(question.id) },
      make("i"),
    ),
  }));
  return {
    node: make(
      "nav",
      { class: "steps", "aria-label": word("strip.questions") },
      ...steps.map(({ node }) => node),
    ),
    show(answer: DesignAnswer, current: string | undefined): void {
      steps.forEach(({ question, node }, index) => {
        const progress = progressIn([question], answer);
        const { done, of } = progress;
        node.style.setProperty("--done", String(of > 0 ? done / of : 1));
        node.setAttribute("aria-current", String(question.id === current));
        const words = word("strip.question", {
          number: index + 1,
          question: question.question,
          answered: word("round.answered", progress),
        });
        node.title = words;
        node.setAttribute("aria-label", words);
      });
    },
  };
}
