import { make } from "@melodic-software/design-system";

import type { progressIn } from "../../core/navigation.ts";
import type { Plan, PlannedQuestion } from "../../core/plan.ts";
import { word } from "../strings.ts";

type Progress = ReturnType<typeof progressIn>;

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
    show(progressOf: (question: PlannedQuestion) => Progress, current: string | undefined): void {
      steps.forEach(({ question, node }, index) => {
        const progress = progressOf(question);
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
