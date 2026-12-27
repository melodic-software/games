import { make } from "@melodic-software/screen-parts";

import { copyAt } from "../pictures/piece.ts";
import { liveFaceOf, type PlacedOption, type Plan, type PlannedOption } from "../round/plan.ts";
import { openPlay } from "./play.ts";

interface Given extends Pick<Parameters<typeof openPlay>[0], "pressed" | "escapeTaken" | "played"> {
  readonly plan: Plan;
  readonly preparing: (words: string | undefined) => void;
}

/** The page where an option is played: what to look at, and the game below it. Without a game it stays empty. */
export function openPlaying({ plan, preparing, ...heard }: Given) {
  const whereToLook = make("p", { class: "where-to-look" });
  const game =
    plan.game &&
    openPlay({
      ...heard,
      game: plan.game,
      preparing(words) {
        preparing(words);
        node.classList.toggle("is-preparing", words !== undefined);
      },
    });
  const node = make("div", { class: "playing" }, whereToLook, game?.node);
  return {
    node,
    begin({ question, option }: PlacedOption, moment: string | undefined): void {
      const still = liveFaceOf(option, moment);
      whereToLook.textContent = question.whilePlaying ?? question.moment;
      whereToLook.hidden = whereToLook.textContent === "";
      void game?.begin(
        { question, option, moment },
        still && copyAt(still, innerWidth * devicePixelRatio),
      );
    },
    change: (option: PlannedOption): void => game?.change(option),
    press: (command: string): void => game?.press(command),
    stop: (): void => game?.stop(),
    prepare: async (): Promise<void> => game?.prepare(),
  };
}
