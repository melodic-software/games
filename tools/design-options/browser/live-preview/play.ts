import { withTodaysNames } from "@melodic-software/command-runner/format-names.ts";
import { make, reasonOf, say } from "@melodic-software/design-system";

import type { PlannedGame, PlannedOption, PlannedQuestion } from "../../core/plan.ts";
import { word } from "../strings.ts";
import { findGame, pause } from "./find-game.ts";
import { type FromGame, type ToGame, withTalk } from "./talk.ts";

interface Given {
  readonly game: PlannedGame;
  readonly pressed: (key: string) => void;
  readonly escapeTaken: (isTaken: boolean) => void;
  readonly played: () => void;
  readonly preparing: (words: string | undefined) => void;
}
interface Wanted {
  readonly question: PlannedQuestion;
  readonly option: PlannedOption;
  readonly moment: string | undefined;
}
type Message = FromGame & { readonly format: string };

const longestSilenceMilliseconds = 30_000;
const restAfterOpeningMilliseconds = 1500;
const quietMilliseconds = 700;
const longestQuietMilliseconds = 6000;

async function painted(): Promise<void> {
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
}

function listenForQuiet() {
  let last = 0;
  const hear = (): void => {
    last = performance.now();
  };
  for (const kind of ["keydown", "pointerdown", "wheel"]) {
    addEventListener(kind, hear, { capture: true, passive: true });
  }
  return async (): Promise<void> => {
    const end = performance.now() + longestQuietMilliseconds;
    while (performance.now() < Math.min(end, last + quietMilliseconds)) {
      await pause(50);
    }
  };
}

function wordsOf({ done, words }: Extract<FromGame, { says: "loading" }>): string {
  return [
    words ? word("game.doing", { words }) : "",
    done === undefined ? "" : word("game.share", { percent: Math.round(done * 100) }),
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * Runs the real game in the place of the pictures. It is prepared while the pictures are looked at:
 * it has computed everything, but it draws nothing and makes no sound until it is seen.
 */
export function openPlay({ game, pressed, escapeTaken, played, preparing }: Given) {
  const words = make("span");
  const notice = make("p", { class: "starting", role: "status" }, make("i"), words);
  const still = make("img", { alt: "" });
  const node = make("div", { class: "play takes-hands" }, still, notice);
  const quiet = listenForQuiet();
  let frame: HTMLIFrameElement | undefined;
  let origin = "";
  let state: "absent" | "loading" | "ready" | "failed" = "absent";
  let wanted: Wanted | undefined;
  let turn = 0;
  let patience = 0;

  function tell(message: ToGame): void {
    const whole = { format: "design-round-message", version: 1, ...message };
    frame?.contentWindow?.postMessage(whole, origin);
  }
  function fail(reason: string): void {
    clearTimeout(patience);
    state = "failed";
    preparing(undefined);
    node.classList.add("failed");
    if (node.classList.contains("there")) {
      node.classList.remove("there");
      frame?.blur();
    }
    say(words, word("game.failed", { game: game.name, reason }));
  }
  function wait(): void {
    clearTimeout(patience);
    patience = window.setTimeout(() => fail(word("game.noSign")), longestSilenceMilliseconds);
  }
  function showStarting(now: string): void {
    say(words, word("game.starting", { game: game.name, now }));
  }
  function begin(): void {
    if (!wanted) {
      return;
    }
    turn += 1;
    const { option, question, moment } = wanted;
    const { startsAt } = question;
    const numbers = question.options.flatMap(({ canBePlayed }, index) =>
      canBePlayed ? [String(index + 1)] : [],
    );
    tell({
      says: "begin",
      variant: option.variant,
      ...(startsAt !== undefined && { startsAt }),
      ...(moment !== undefined && { moment }),
      turn,
      keys: [...numbers, "Escape"],
    });
  }
  const answers: {
    readonly [Kind in FromGame["says"]]: (message: Extract<FromGame, { says: Kind }>) => void;
  } = {
    loading(message) {
      const now = wordsOf(message);
      preparing(word("game.preparing", { game: game.name, now }));
      showStarting(now);
      wait();
    },
    ready() {
      clearTimeout(patience);
      state = "ready";
      preparing(undefined);
      begin();
    },
    shown(message) {
      if (wanted && message.turn === turn) {
        node.classList.add("there");
        frame?.focus();
        played();
      }
    },
    escape: ({ isTaken }) => escapeTaken(isTaken),
    key: ({ key }) => pressed(key),
    failed: (message) => fail(message.words),
  };
  const giveKeysBack = (): void => {
    if (node.classList.contains("there")) {
      frame?.focus();
    }
  };
  addEventListener("click", () => setTimeout(giveKeysBack), { capture: true });
  addEventListener(
    "message",
    ({ source, origin: from, data }: MessageEvent<Message | undefined>) => {
      const isGame = frame && source === frame.contentWindow && from === origin;
      const { format } = withTodaysNames({ format: data?.format });
      const isTalking = isGame && format === "design-round-message";
      if (data && isTalking && Object.hasOwn(answers, data.says)) {
        answers[data.says](data as never);
      }
    },
  );

  async function load(): Promise<void> {
    if (state === "loading" || state === "ready") {
      return;
    }
    state = "loading";
    frame?.remove();
    node.classList.remove("failed");
    const meanwhile = word("game.meanwhile");
    preparing(word("game.preparing", { game: game.name, now: meanwhile }));
    showStarting(meanwhile);
    try {
      const address = await findGame(game.address);
      origin = new URL(address).origin;
      if (!wanted) {
        await quiet();
      }
      await painted();
      frame = make("iframe", {
        src: withTalk(address, location.href),
        title: game.name,
        allow: "autoplay; gamepad",
      });
      wait();
      node.prepend(frame);
    } catch (error) {
      fail(reasonOf(error));
    }
  }

  return {
    node,
    async prepare(): Promise<void> {
      await pause(restAfterOpeningMilliseconds);
      await load();
    },
    async begin(next: Wanted, picture: string | undefined): Promise<void> {
      wanted = next;
      still.hidden = picture === undefined;
      still.src = picture ?? "";
      node.classList.remove("there");
      if (state === "ready") {
        showStarting("");
        begin();
      } else {
        await load();
      }
    },
    change(option: PlannedOption): void {
      if (!wanted) {
        return;
      }
      wanted = { ...wanted, option };
      if (node.classList.contains("there")) {
        turn += 1;
        tell({ says: "change", variant: option.variant, turn });
        frame?.focus();
      } else if (state === "ready") {
        begin();
      } else {
        void load();
      }
    },
    press(command: string): void {
      tell({ says: "press", command });
      frame?.focus();
    },
    stop(): void {
      wanted = undefined;
      tell({ says: "rest" });
      escapeTaken(false);
      node.classList.remove("there");
      window.focus();
    },
  };
}
