import { appendFile, mkdir, readFile, rm } from "node:fs/promises";
import { constants } from "node:http2";
import { join } from "node:path";

import { withTodaysNames } from "@melodic-software/command-runtime/format-names.ts";
import { jsonFolder, Refusal } from "@melodic-software/local-web-server";
import { Ajv2020 } from "ajv/dist/2020.js";

import { takenOver } from "../core/conflict-status.ts";
import type { DesignAnswer } from "../core/generated/design-answer.ts";
import type { Sent } from "../core/plan.ts";
import words from "./design-options.en.json" with { type: "json" };

interface Given {
  readonly folder: string;
  readonly round: string;
  readonly edition: string;
  readonly everyOpeningStartsWith?: DesignAnswer | null;
  readonly opened?: (answer: DesignAnswer | null) => void;
  readonly saved?: (answer: DesignAnswer) => void;
}
export type Answers = ReturnType<typeof keepAnswers>;

const { HTTP_STATUS_INTERNAL_SERVER_ERROR: ownFault } = constants;
const contract = join(import.meta.dirname, "../schemas/design-answer.schema.json");
const isAnswer = new Ajv2020({ strict: false }).compile<DesignAnswer>(
  JSON.parse(await readFile(contract, "utf8")),
);

const numbersIn = (sent: unknown): readonly number[] =>
  Array.isArray(sent) ? sent.filter((one) => typeof one === "number") : [];

function openedSent(sent: unknown): Sent {
  const { visit, edition, knows, answer: asSent } = Object(sent);
  const answer = withTodaysNames(asSent);
  if (typeof visit !== "number" || !isAnswer(answer)) {
    throw new Refusal(words.noAnswer);
  }
  return { visit, edition, knows: numbersIn(knows), answer };
}

/**
 * Keeps the answer to a round in two files. `<round>.json` is how it stands now.
 * `<round>.history.jsonl` has every state that was ever sent, so nothing said is lost. What an
 * older window sent is only there, marked as refused.
 */
export function keepAnswers(given: Given) {
  const { folder, round, edition, everyOpeningStartsWith, opened, saved } = given;
  const kept = jsonFolder(folder);
  let visit = 0;
  let turn: Promise<unknown> = Promise.resolve();

  function inTurn<Done>(work: () => Promise<Done>): Promise<Done> {
    const mine = turn.then(work);
    turn = mine.catch(() => undefined);
    return mine;
  }
  async function read(): Promise<DesignAnswer | null> {
    const answer = withTodaysNames(await kept.read(round).catch(() => "unreadable"));
    if (answer === undefined || isAnswer(answer)) {
      return answer ?? null;
    }
    const file = join(folder, `${round}.json`);
    throw new Refusal(words.unreadable.replace("{file}", file), ownFault);
  }
  async function note(answer: DesignAnswer, isRefused: boolean): Promise<void> {
    await mkdir(folder, { recursive: true });
    const savedAt = new Date().toISOString();
    const state = { savedAt, ...(isRefused && { refused: true }), answer };
    await appendFile(join(folder, `${round}.history.jsonl`), `${JSON.stringify(state)}\n`);
  }
  async function write(answer: DesignAnswer): Promise<void> {
    await note(answer, false);
    await kept.write(round, answer);
  }

  return {
    open: () =>
      inTurn(async () => {
        if (everyOpeningStartsWith !== undefined) {
          await rm(folder, { recursive: true, force: true });
        }
        if (everyOpeningStartsWith) {
          await write(everyOpeningStartsWith);
        }
        const answer = await read();
        visit = Math.max(Date.now(), visit + 1);
        opened?.(answer);
        return { visit, edition, answer };
      }),

    save: (sent: unknown) =>
      inTurn(async () => {
        const { visit: from, edition: shown, knows, answer } = openedSent(sent);
        if (answer.round !== round) {
          throw new Refusal(words.anotherRound);
        }
        const before = await read();
        const isOutdated = shown !== edition;
        if (isOutdated || from < visit || (before && !knows.includes(before.changedAt))) {
          await note(answer, true);
          throw new Refusal(isOutdated ? words.otherOptions : words.openedElsewhere, takenOver);
        }
        await write(answer);
        visit = Math.max(visit, from);
        saved?.(answer);
      }),
  };
}
