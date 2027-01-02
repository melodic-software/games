import type { BlindOpening, BlindSent } from "../../core/blind-round.ts";
import type { Opening, Sent } from "../../core/plan.ts";

/** What the page itself sends, for a test without a browser. */
export function post(address: string, content: object, headers: object = {}): Promise<Response> {
  return fetch(address, {
    method: "POST",
    headers: { "content-type": "application/json", origin: new URL(address).origin, ...headers },
    body: JSON.stringify(content),
  });
}

/** Opens the round as a page does. */
export const openRound = async (home: string): Promise<Opening> =>
  (await post(`${home}opening`, {})).json() as Promise<Opening>;

export const openBlind = async (home: string): Promise<BlindOpening> =>
  (await post(`${home}opening`, {})).json() as Promise<BlindOpening>;

export const sendBlind = (home: string, sent: BlindSent): Promise<Response> =>
  post(`${home}answer`, sent);

export const sendAnswer = (home: string, sent: Partial<Sent>): Promise<Response> =>
  post(`${home}answer`, sent);
