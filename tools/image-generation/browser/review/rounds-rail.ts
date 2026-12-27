import { make, say } from "@melodic-software/design-system";

import { bestIsMissing, type Judging } from "./session.ts";
import { roundWords, word } from "./strings.ts";

function leftWords(count: number): string {
  if (count === 0) {
    return word("left.none");
  }
  return count === 1 ? word("left.one") : word("left.many", { count });
}

/** Every round with a dot for each picture, and how much is left. */
export function roundsRail(judging: Judging) {
  const left = make("p", { class: "left", role: "status" });
  const stops = judging.rounds.map((round, index) => {
    const dots = round.pictures.map(() => make("i", { class: "dot" }));
    const stop = make(
      "button",
      {
        type: "button",
        class: "rail-stop",
        title: roundWords(round),
        onclick: () => judging.go(judging.openStep(index)),
      },
      make("span", { class: "rail-words" }, roundWords(round)),
      make("span", { class: "dots", "aria-hidden": "true" }, ...dots),
    );
    return { round, stop, dots };
  });

  return {
    node: make(
      "nav",
      { class: "rail", "aria-label": word("rail.title") },
      ...stops.map(({ stop }) => stop),
    ),
    left,
    show(): void {
      const undecided = judging.rounds.find((round) => bestIsMissing(round).length > 0);
      say(
        left,
        undecided ? word("left.best", { round: roundWords(undecided) }) : leftWords(judging.left),
      );
      for (const [index, { round, stop, dots }] of stops.entries()) {
        const judged = round.pictures.filter(({ verdict }) => verdict).length;
        const filling = { round: roundWords(round), judged, pictures: round.pictures.length };
        stop.setAttribute("aria-current", index === judging.step.round ? "step" : "false");
        stop.setAttribute("aria-label", word("rail.stop", filling));
        for (const [place, dot] of dots.entries()) {
          dot.dataset["verdict"] = round.pictures[place]?.verdict ?? "";
        }
      }
    },
  };
}
