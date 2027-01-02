import {
  button,
  isEnterToSend,
  type KeyAction,
  make,
  say,
  setLatched,
  setWords,
} from "@melodic-software/design-system";

import { verdicts } from "./messages.ts";
import { bestIsMissing, bestOf, isFinished, type Judging } from "./session.ts";
import { verdictIcons, verdictWords, word } from "./strings.ts";

const group = word("keys.judge");

function questionOf(judging: Judging): string {
  const { picture, round, notice } = judging;
  if (notice) {
    return notice;
  }
  if (picture) {
    return word("judge.howGood");
  }
  if (bestIsMissing(round).length > 0) {
    return word("judge.whichIsBest");
  }
  if (!isFinished(round)) {
    return word("judge.notAllJudged");
  }
  const best = bestOf(round);
  return best ? word("judge.bestIs", { letter: best.letter }) : word("judge.noneGoodEnough");
}

function wayOn({ next, picture, round, rounds, step }: Judging): string {
  if (!picture && bestIsMissing(round).length > 0) {
    return word("next.chooseBest");
  }
  if (next === "names") {
    return word("next.names");
  }
  if (!next || next.step.round === step.round) {
    return word(next && !next.step.letter ? "next.finishRound" : "next.picture");
  }
  return word("next.round", { subject: rounds[next.step.round]?.subject ?? "" });
}

/** The three verdicts, a place for words, and the way on. */
export function judgeRow(judging: Judging, showNames: () => void) {
  const letter = make("b", { class: "badge judge-letter" });
  const question = make("p", { class: "judge-question", role: "status" });
  const buttons = verdicts.map((verdict, index) =>
    button(
      {
        words: verdictWords[verdict],
        shortcut: `${index + 1}`,
        icon: verdictIcons[verdict],
        class: `verdict ${verdict}`,
      },
      () => judging.judge(verdict),
    ),
  );
  const none = button({ words: word("judge.none"), shortcut: "N", class: "judge-none" }, () =>
    judging.rejectAll(),
  );
  const choices = make("div", { class: "judge-choices" }, ...buttons, none);
  const candidates = make("div", { class: "judge-choices" });
  for (const row of [choices, candidates]) {
    row.addEventListener("click", ({ target, detail }) => {
      const pressed = target instanceof Element && target.closest("button");
      const isByMouse = detail > 0;
      if (pressed && isByMouse) {
        pressed.blur();
      }
    });
  }
  const words = make("textarea", {
    class: "field",
    rows: 2,
    oninput: () => judging.write(words.value),
  });
  const go = button({ words: word("next"), shortcut: word("key.enter") }, proceed, "go");
  words.addEventListener("keydown", (event) => {
    const isSending = isEnterToSend(event);
    if (event.key === "Escape" || isSending) {
      event.preventDefault();
      words.blur();
      if (isSending) {
        proceed();
      }
    }
  });

  function proceed(): void {
    const { next } = judging;
    if (next === "names") {
      showNames();
    } else if (next) {
      judging.go(next.step);
    }
  }

  const keys: readonly KeyAction[] = [
    ...verdicts.map((verdict, index) => ({
      keys: [`${index + 1}`],
      shown: `${index + 1}`,
      does: verdictWords[verdict],
      group,
      press: () => judging.judge(verdict),
    })),
    {
      keys: ["n"],
      shown: "N",
      does: word("keys.judge.none"),
      group,
      press: () => judging.rejectAll(),
    },
    {
      keys: ["Control+z"],
      shown: word("key.undo"),
      does: word("keys.judge.takeBack"),
      group,
      isReady: () => judging.canTakeBack,
      press: () => judging.takeBack(),
    },
    { keys: ["w"], shown: "W", does: word("keys.judge.write"), group, press: () => words.focus() },
    {
      keys: ["Enter"],
      shown: word("key.enter"),
      does: word("keys.judge.goOn"),
      group,
      press: proceed,
    },
  ];
  return {
    node: make(
      "section",
      { class: "judge", "aria-label": word("judge.title") },
      make("div", { class: "judge-asks" }, letter, question),
      choices,
      candidates,
      make("div", { class: "judge-words" }, words, make("kbd", {}, "W")),
      go,
    ),
    keys,
    show(): void {
      const { picture, round } = judging;
      say(letter, picture?.letter ?? "");
      letter.hidden = !picture;
      say(question, questionOf(judging));
      question.classList.toggle("decided", !picture && isFinished(round));
      for (const [index, one] of buttons.entries()) {
        setLatched(one, picture !== undefined && picture.verdict === verdicts[index]);
      }
      choices.hidden = !picture;
      none.disabled = !judging.canRejectAll;
      const open = picture ? [] : bestIsMissing(round);
      candidates.hidden = open.length === 0;
      candidates.replaceChildren(
        ...open.map((one) =>
          button({ words: one.letter, icon: "best" }, () => judging.judge("best", one.letter)),
        ),
      );
      const said = picture ? picture.note : round.remark;
      if (words.value !== said) {
        words.value = said;
      }
      const wanted = picture
        ? word("judge.aboutPicture", { letter: picture.letter })
        : word("judge.aboutRound");
      words.placeholder = wanted;
      words.setAttribute("aria-label", wanted);
      setWords(go, wayOn(judging));
      go.disabled = judging.next === undefined;
    },
  };
}
