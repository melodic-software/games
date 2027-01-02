import { newIdAlsoOnPlainHttp } from "../../core/annotation.ts";
import { errorOf } from "../../core/asked.ts";
import type { Asked, Done, FilePiece, Outcome } from "../../core/wire.ts";
import { patienceFor } from "./patience.ts";

interface Waiting extends PromiseWithResolvers<Done> {
  readonly text: string;
  readonly milliseconds: number;
  patience?: ReturnType<typeof setTimeout>;
}

export function openRequests(tooLate: () => void) {
  const waiting = new Map<string, Waiting>();
  let send: ((text: string) => void) | undefined;

  function say(one: Waiting): void {
    clearTimeout(one.patience);
    if (send) {
      one.patience = setTimeout(tooLate, one.milliseconds);
      send(one.text);
    }
  }
  return {
    ask(asked: Asked | FilePiece): Promise<Done> {
      const request = newIdAlsoOnPlainHttp();
      const text = JSON.stringify({ ...asked, request });
      const one = { ...Promise.withResolvers<Done>(), text, milliseconds: patienceFor(asked) };
      waiting.set(request, one);
      say(one);
      return one.promise;
    },
    settle(request: string, outcome: Outcome): void {
      const one = waiting.get(request);
      waiting.delete(request);
      clearTimeout(one?.patience);
      if (outcome.isDone) {
        one?.resolve(outcome);
      } else {
        one?.reject(errorOf(outcome));
      }
    },
    sendBy(next: ((text: string) => void) | undefined): void {
      send = next;
      waiting.forEach(say);
    },
  };
}
