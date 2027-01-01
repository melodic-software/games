import { icon, make, softEnd } from "@melodic-software/design-system";

import type { BlindReply, Reveal, RevealedOption } from "../../core/blind-round.ts";
import { faceOf, type Plan, type PlannedQuestion } from "../../core/plan.ts";
import { wordsField } from "../answer/text-area.ts";
import { smallPicture } from "../options/thumbnail.ts";
import { word } from "../strings.ts";
import type { BlindSession } from "./blind-session.ts";
import { isPreferred } from "./question-page.ts";

interface Given {
  readonly plan: Plan;
  readonly session: BlindSession;
  readonly reveal: Reveal;
}

function cardOf(
  { options }: PlannedQuestion,
  { letter, name, about }: RevealedOption,
  reply: BlindReply | undefined,
): HTMLElement {
  const option = options.find(({ id }) => id === letter);
  const isChosen = isPreferred(reply, letter);
  return make(
    "figure",
    { class: "blind-card", "data-chosen": isChosen },
    smallPicture(option && faceOf(option), { wide: "40vw" }),
    make(
      "figcaption",
      {},
      make("div", { class: "blind-name" }, make("kbd", {}, letter), make("h3", {}, name)),
      isChosen
        ? make("p", { class: "blind-chosen" }, icon("best"), word("blind.yourChoice"))
        : undefined,
      make("p", {}, about),
    ),
  );
}

function outcomeOf(reply: BlindReply | undefined, options: readonly RevealedOption[]): string {
  const chosen = options.find(({ letter }) => isPreferred(reply, letter));
  return chosen ? word("blind.preferred", { name: chosen.name }) : word("blind.sawNoDifference");
}

export function openRevealPage({ plan, session, reveal }: Given) {
  const sectionOf = (question: PlannedQuestion): HTMLElement => {
    const { id, question: words } = question;
    const reply = session.replyTo(id);
    const options = reveal[id] ?? [];
    const field = wordsField(
      { "aria-label": `${words} ${word("answer.words")}`, placeholder: word("blind.why") },
      (said) => session.write(id, said),
    );
    field.value = reply?.words ?? "";
    return make(
      "section",
      { class: "blind-revealed" },
      make("h2", {}, words),
      make("p", { class: "blind-outcome" }, outcomeOf(reply, options)),
      make("div", { class: "blind-cards" }, ...options.map((one) => cardOf(question, one, reply))),
      field,
    );
  };
  const aboutAll = wordsField(
    { "aria-label": word("result.elseName"), placeholder: word("result.ask") },
    session.writeAboutAll,
  );
  aboutAll.value = session.now.words;
  const saved = word(plan.isPractice ? "ending.practice" : "ending.saved");
  const node = make(
    "main",
    { class: "blind-reveal takes-hands", tabindex: "-1" },
    make(
      "header",
      {},
      make("h1", {}, word("ending.title")),
      make("p", { class: "lead", role: "status" }, `${saved} ${word("ending.close")}`),
    ),
    ...plan.questions.map(sectionOf),
    make("section", { class: "blind-revealed" }, make("h2", {}, word("result.else")), aboutAll),
  );
  return { node, dispose: softEnd(node) };
}
