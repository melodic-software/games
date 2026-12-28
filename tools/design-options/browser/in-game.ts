import type * as FormatNames from "@melodic-software/command-runner/format-names.ts";

import type { DesignRoundMessage } from "../core/generated/design-round-message.ts";
import type { FromGame, ToGame } from "./live-preview/talk.ts";

type ToShow = Extract<ToGame, { says: "begin" | "change" }>;

/**
 * What a game does for the page of a design round. Every part of it may take its time: begin and
 * change never run at the same time.
 */
export interface AnsweringGame {
  /**
   * Plays this variant from startsAt, with sound. moment is the id of the picture that was looked
   * at.
   */
  begin(variant: unknown, startsAt?: string, moment?: string): unknown;
  /** Goes on at the same place, as this variant. */
  change(variant: unknown): unknown;
  /** Does one of the commands in the round file. */
  press?(command: string): unknown;
  /**
   * Nobody sees the game now, so it is silent and draws as little as it can. While begin or change
   * still runs, it is called at once, and again after them.
   */
  rest?(): unknown;
}

const page = new URL(import.meta.url).origin;
// A game has no import map for this file, so the table is asked for by its address at the page.
const { withTodaysNames }: typeof FormatNames = await import(
  new URL("format-names.ts", import.meta.url).href
);
const framesUntilShown = 3;
const mostLettersInReason = 300;
const numberKey = /^(?:Digit|Numpad)(\d)$/;
const takesNoLetters = /^(?:button|checkbox|color|file|image|radio|range|reset|submit)$/;

function say(message: FromGame): void {
  const whole: DesignRoundMessage = { format: "design-round-message", version: 1, ...message };
  parent.postMessage(whole, page);
}
const sayFailed = (reason: unknown): void => {
  const words = reason instanceof Error ? reason.message : String(reason);
  say({ says: "failed", words: words.slice(0, mostLettersInReason) });
};

function isWriting(event: KeyboardEvent): boolean {
  const [field] = event.composedPath();
  if (field instanceof HTMLInputElement) {
    return !takesNoLetters.test(field.type);
  }
  return (
    field instanceof HTMLTextAreaElement ||
    (field instanceof HTMLElement && field.isContentEditable)
  );
}

/**
 * For the game: answers the page of a design round in design-round-message/1. Load it from the
 * `look-round` query parameter only after checking its hostname is 127.0.0.1 or localhost (see
 * node/examples/frog-hop/main.ts). It changes nothing by itself, and needs nothing else.
 */
export function answerDesignRound(game: AnsweringGame) {
  let keys: readonly string[] = [];
  let isEscapeTaken = false;
  let rests = 0;
  let showing = Promise.resolve();

  async function shown(turn: number): Promise<void> {
    for (let frame = 0; frame < framesUntilShown; frame += 1) {
      await new Promise(requestAnimationFrame);
    }
    say({ says: "shown", turn });
  }
  async function show(asked: ToShow, restsBefore: number): Promise<void> {
    if (rests > restsBefore) {
      return;
    }
    if (asked.says === "begin") {
      keys = asked.keys;
      await game.begin(asked.variant, asked.startsAt, asked.moment);
    } else {
      await game.change(asked.variant);
    }
    if (rests > restsBefore) {
      await game.rest?.();
      return;
    }
    if (asked.says === "begin") {
      focus();
    }
    void shown(asked.turn);
  }
  async function answer(asked: ToGame): Promise<void> {
    if (asked.says === "press") {
      await game.press?.(asked.command);
    } else if (asked.says === "rest") {
      rests += 1;
      keys = [];
      isEscapeTaken = false;
      await game.rest?.();
    } else {
      const restsBefore = rests;
      showing = showing.then(() => show(asked, restsBefore)).catch(sayFailed);
    }
  }
  addEventListener("message", ({ source, origin, data }) => {
    const { format } = withTodaysNames({ format: data?.format });
    if (source === parent && origin === page && format === "design-round-message") {
      answer(data).catch(sayFailed);
    }
  });
  function handOver(event: KeyboardEvent): void {
    const number = numberKey.exec(event.code)?.[1];
    const key = number ?? event.key;
    const isForGame = number ? isWriting(event) : key === "Escape" && isEscapeTaken;
    const isShortcut = event.ctrlKey || event.metaKey || event.altKey;
    if (isForGame || isShortcut || !keys.includes(key)) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === "keydown" && !event.repeat) {
      say({ says: "key", key });
    }
  }
  addEventListener("keydown", handOver, { capture: true });
  addEventListener("keyup", handOver, { capture: true });

  return {
    loading: (done: number, words: string): void => say({ says: "loading", done, words }),
    ready: (): void => say({ says: "ready" }),
    escape(isTaken: boolean): void {
      isEscapeTaken = isTaken;
      say({ says: "escape", isTaken });
    },
    failed: sayFailed,
  };
}

/** Games already call it by this name. */
export const answerLookRound = answerDesignRound;
