import { icon, make, softEnd } from "@melodic-software/design-system";

import type { BlindReply, Reveal, RevealedOption } from "../../core/blind-round.ts";
import { faceOf, type Plan, type PlannedQuestion, type PlannedShow } from "../../core/plan.ts";
import { wordsField } from "../answer/text-area.ts";
import { smallPicture } from "../options/thumbnail.ts";
import { word } from "../strings.ts";
import type { BlindSession } from "./blind-session.ts";
import { isPreferred } from "./question-page.ts";
import { openSounds } from "./sounds.ts";

interface Given {
  readonly plan: Plan;
  readonly session: BlindSession;
  readonly reveal: Reveal;
}

interface Card {
  readonly question: PlannedQuestion;
  readonly revealed: RevealedOption;
  readonly reply: BlindReply | undefined;
  readonly playerFor: (sound: PlannedShow) => HTMLElement;
}

function cardOf({ question, revealed, reply, playerFor }: Card): HTMLElement {
  const { letter, name, about, aboutAt = {}, doubt } = revealed;
  const option = question.options.find(({ id }) => id === letter);
  const face = option && faceOf(option);
  const atMoments = question.moments.flatMap((moment) => {
    const words = aboutAt[moment.id];
    return words ? [make("dt", {}, moment.name), make("dd", {}, words)] : [];
  });
  const isChosen = isPreferred(reply, letter);
  return make(
    "figure",
    { class: "blind-card", "data-chosen": isChosen },
    face?.kind === "sound" ? playerFor(face) : smallPicture(face, { wide: "40vw" }),
    make(
      "figcaption",
      {},
      make("div", { class: "blind-name" }, make("kbd", {}, letter), make("h3", {}, name)),
      isChosen
        ? make("p", { class: "blind-chosen" }, icon("best"), word("blind.yourChoice"))
        : undefined,
      make("p", {}, about),
      atMoments.length > 0 ? make("dl", {}, ...atMoments) : undefined,
      doubt ? make("p", {}, make("strong", {}, word("answer.risk", { doubt }))) : undefined,
    ),
  );
}

function outcomeOf(reply: BlindReply | undefined, options: readonly RevealedOption[]): string {
  const chosen = options.find(({ letter }) => isPreferred(reply, letter));
  return chosen ? word("blind.preferred", { name: chosen.name }) : word("blind.sawNoDifference");
}

export function openRevealPage({ plan, session, reveal }: Given) {
  const node = make("main", { class: "blind-reveal takes-hands", tabindex: "-1" });
  const { playerFor, dispose: disposeSounds } = openSounds(node);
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
      make(
        "div",
        { class: "blind-cards" },
        ...options.map((revealed) => cardOf({ question, revealed, reply, playerFor })),
      ),
      field,
    );
  };
  const aboutAll = wordsField(
    { "aria-label": word("result.elseName"), placeholder: word("result.ask") },
    session.writeAboutAll,
  );
  aboutAll.value = session.now.words;
  const saved = word(plan.isPractice ? "ending.practice" : "ending.saved");
  node.append(
    make(
      "header",
      {},
      make("h1", {}, word("ending.title")),
      make("p", { class: "lead", role: "status" }, `${saved} ${word("ending.close")}`),
    ),
    ...plan.questions.map(sectionOf),
    make("section", { class: "blind-revealed" }, make("h2", {}, word("result.else")), aboutAll),
  );
  const disposeEnd = softEnd(node);
  return {
    node,
    dispose(): void {
      disposeEnd();
      disposeSounds();
    },
  };
}
