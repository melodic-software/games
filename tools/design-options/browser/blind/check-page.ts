import { cap, make } from "@melodic-software/design-system";

import type { Plan } from "../../core/plan.ts";
import { word } from "../strings.ts";
import type { BlindSession } from "./blind-session.ts";
import { choiceWords } from "./question-page.ts";

interface Given {
  readonly plan: Plan;
  readonly session: BlindSession;
  readonly goToQuestion: (question: string) => void;
  readonly finish: () => void;
}

export function openCheckPage({ plan, session, goToQuestion, finish }: Given) {
  const rows = make("div", { class: "blind-rows" });
  const finishKey = cap({ words: word("blind.finish"), shortcut: word("key.enter") }, finish, "go");
  const node = make(
    "main",
    { class: "blind-check takes-hands", tabindex: "-1" },
    make("h1", {}, word("blind.choices")),
    rows,
    make("p", { class: "lead" }, word("blind.fixed")),
    make("div", { class: "begin" }, finishKey),
  );
  return {
    node,
    wait(): void {
      node.inert = true;
    },
    show(): void {
      rows.replaceChildren(
        ...plan.questions.map((question) =>
          make(
            "button",
            { type: "button", class: "blind-row", onclick: () => goToQuestion(question.id) },
            make("span", {}, question.question),
            " ",
            make("b", {}, choiceWords(question, session.replyTo(question.id))),
          ),
        ),
      );
    },
  };
}
