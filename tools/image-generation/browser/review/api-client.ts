import { withinTime } from "@melodic-software/design-system";

import type { Judgment, NamedRound, Opening } from "./messages.ts";

const milliseconds = 8000;

const ask = <Answer>(address: string, sent?: object): Promise<Answer> =>
  withinTime({ milliseconds }, async (signal) => {
    const content = sent && {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(sent),
    };
    const answer = await fetch(address, { ...content, signal });
    if (!answer.ok) {
      throw new Error(await answer.text());
    }
    return answer.json();
  });

export const pictureAddress = (mark: string): string => `/pictures/${mark}`;
export const askOpening = (): Promise<Opening> => ask("/rounds");
export const askResult = (): Promise<NamedRound[]> => ask("/result");
export const savePick = (round: string, judgment: Judgment): Promise<unknown> =>
  ask(`/picks/${round}`, judgment);
export const finish = (): Promise<unknown> => ask("/finish", {});
