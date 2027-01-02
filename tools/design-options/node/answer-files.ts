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
  readonly edition?: string;
  readonly everyOpeningStartsWith?: DesignAnswer | null;
  readonly refuseFound?: (before: DesignAnswer | null) => void;
  readonly prepared?: (before: DesignAnswer | null) => Promise<DesignAnswer>;
  readonly checked?: (answer: DesignAnswer) => void;
  readonly opened?: (answer: DesignAnswer | null) => void;
  readonly saved?: (answer: DesignAnswer) => void;
}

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
  const { folder, round, edition, everyOpeningStartsWith } = given;
  const { refuseFound, prepared, checked, opened, saved } = given;
  const kept = jsonFolder(folder);
  let visit = 0;
  const waiting = new Map<() => void, number>();
  let lastRefused = "";
  let turn: Promise<unknown> = Promise.resolve();

  function inTurn<Done>(work: () => Promise<Done>): Promise<Done> {
    const mine = turn.then(work);
    turn = mine.catch(() => undefined);
    return mine;
  }
  function tellReplaced(): void {
    for (const [tell, own] of waiting) {
      if (own < visit) {
        waiting.delete(tell);
        tell();
      }
    }
  }
  async function read(): Promise<DesignAnswer | null> {
    const answer = withTodaysNames(await kept.read(round).catch(() => "unreadable"));
    if (answer === undefined || isAnswer(answer)) {
      return answer ?? null;
    }
    const file = join(folder, `${round}.json`);
    throw new Refusal(words.unreadable.replace("{file}", file), ownFault);
  }
  async function note(what: object): Promise<void> {
    await mkdir(folder, { recursive: true });
    const state = { savedAt: new Date().toISOString(), ...what };
    await appendFile(join(folder, `${round}.history.jsonl`), `${JSON.stringify(state)}\n`);
  }
  async function write(answer: DesignAnswer): Promise<void> {
    await note({ answer });
    await kept.write(round, answer);
  }

  async function noteIfRefused(before: DesignAnswer | null, answer: DesignAnswer): Promise<void> {
    try {
      refuseFound?.(before);
    } catch (refusal) {
      await note({ refused: true, answer });
      throw refusal;
    }
  }

  async function prepare(): Promise<DesignAnswer | null> {
    const before = await read();
    refuseFound?.(before);
    const answer = (await prepared?.(before)) ?? before;
    if (answer && answer !== before) {
      await write(answer);
    }
    return answer;
  }

  return {
    now: () => inTurn(read),
    prepare: () => inTurn(prepare),
    noteRefusedOnce: (what: object) =>
      inTurn(async () => {
        const refused = JSON.stringify(what);
        if (refused !== lastRefused) {
          await note({ refused: true, ...what });
          lastRefused = refused;
        }
      }),
    whenNewer(own: number, tell: () => void): () => void {
      if (own < visit) {
        tell();
      } else {
        waiting.set(tell, own);
      }
      return () => waiting.delete(tell);
    },

    open: () =>
      inTurn(async () => {
        if (everyOpeningStartsWith !== undefined) {
          await rm(folder, { recursive: true, force: true });
        }
        if (everyOpeningStartsWith) {
          await write(everyOpeningStartsWith);
        }
        const answer = await prepare();
        visit = Math.max(Date.now(), visit + 1);
        tellReplaced();
        opened?.(answer);
        return { visit, answer };
      }),

    save: (sent: unknown) =>
      inTurn(async () => {
        const { visit: from, edition: shown, knows, answer } = openedSent(sent);
        if (answer.round !== round) {
          throw new Refusal(words.anotherRound);
        }
        const before = await read();
        await noteIfRefused(before, answer);
        const isOutdated = edition !== undefined && shown !== edition;
        if (isOutdated || from < visit || (before && !knows.includes(before.changedAt))) {
          await note({ refused: true, answer });
          throw new Refusal(isOutdated ? words.otherOptions : words.openedElsewhere, takenOver);
        }
        checked?.(answer);
        await write(answer);
        visit = Math.max(visit, from);
        saved?.(answer);
      }),
  };
}
