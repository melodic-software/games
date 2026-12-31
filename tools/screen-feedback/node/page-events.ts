import type { Page, Request, Response } from "playwright-core";

import { recordedAddress, withoutQuery } from "../core/address.ts";
import { timeNow } from "../core/annotation.ts";
import { withoutTyped } from "../core/mask.ts";
import { messageWithoutContent } from "../core/page-error.ts";
import { type Action, type Happened, recordedAction } from "../core/recent.ts";
import type { Thrown } from "./protocol.ts";

const givenUpByPage = "net::ERR_ABORTED";
const mostDocuments = 20;

const isElsewhere = (one: string, other: string): boolean =>
  withoutQuery(one) !== withoutQuery(other);

export interface TypedWords {
  note(document: object, words: readonly string[]): void;
  all(): string[];
}
export function openTypedWords(): TypedWords {
  const wordsOf = new Map<object, readonly string[]>();
  return {
    note(document, words) {
      wordsOf.delete(document);
      wordsOf.set(document, words);
      for (const oldest of [...wordsOf.keys()].slice(0, -mostDocuments)) {
        wordsOf.delete(oldest);
      }
    },
    all: () => [...wordsOf.values()].flat(),
  };
}

interface Given {
  readonly tell: (happened: Happened) => void;
  readonly typed: TypedWords;
  readonly typedNow: () => Promise<string[]>;
}
export function watchPage(page: Page, { tell, typed, typedNow }: Given) {
  let last: string | undefined;
  const typedSoFar = async (): Promise<string[]> => [...(await typedNow()), ...typed.all()];

  async function opened(address: string): Promise<void> {
    last = address;
    const at = timeNow();
    const shown = recordedAddress(address, await typedSoFar());
    if (shown !== "about:blank") {
      tell({ name: "actions", event: { at, action: "open", address: shown } });
    }
  }
  async function tellFailed(request: Request, status?: number): Promise<void> {
    if (/^https?:/.test(request.url())) {
      const [at, answer] = [timeNow(), status !== undefined && { status }];
      const address = recordedAddress(request.url(), await typedSoFar());
      const event = { at, method: request.method(), address, ...answer };
      tell({ name: "failedRequests", event });
    }
  }
  function answered(response: Response): void {
    if (response.status() >= 400) {
      void tellFailed(response.request(), response.status());
    }
  }
  function failed(request: Request): void {
    if (request.failure()?.errorText !== givenUpByPage) {
      void tellFailed(request);
    }
  }
  page.on("response", answered);
  page.on("requestfailed", failed);

  return {
    opened,
    recorded: (action: Action): Action => recordedAction(action, typed.all()),
    wasHere(): void {
      if (last === undefined) {
        void opened(page.url());
      }
    },
    changedAddress(address: string): void {
      if (last === undefined || isElsewhere(address, last)) {
        void opened(address);
      }
    },
    async threw(at: number, { exception, text }: Thrown): Promise<void> {
      const said = exception?.description ?? String(exception?.value ?? text);
      const message = messageWithoutContent(withoutTyped(said, await typedSoFar()));
      tell({ name: "pageErrors", event: { at: new Date(at).toISOString(), message } });
    },
    stop(): void {
      page.off("response", answered);
      page.off("requestfailed", failed);
    },
  };
}
