import type { Page, Request, Response } from "playwright-core";

import { timeNow } from "../core/annotation.ts";
import { withoutTyped } from "../core/mask.ts";
import { messageWithoutContent } from "../core/page-error.ts";
import { type Breadcrumb, type Happened, recordedBreadcrumb } from "../core/recent.ts";
import { recordedUrl, withoutQuery } from "../core/url.ts";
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
  readonly isRecorded: (name: Happened["name"]) => boolean;
  readonly typed: TypedWords;
  readonly typedNow: () => Promise<string[]>;
}
export function watchPage(page: Page, { tell, isRecorded, typed, typedNow }: Given) {
  let last: string | undefined;
  const typedSoFar = async (): Promise<string[]> => [...(await typedNow()), ...typed.all()];

  async function opened(url: string): Promise<void> {
    last = url;
    if (!isRecorded("breadcrumbs")) {
      return;
    }
    const at = timeNow();
    const shown = recordedUrl(url, await typedSoFar());
    if (shown !== "about:blank") {
      tell({ name: "breadcrumbs", event: { at, action: "open", url: shown } });
    }
  }
  async function tellFailed(request: Request, status?: number): Promise<void> {
    if (isRecorded("failedRequests") && /^https?:/.test(request.url())) {
      const [at, answer] = [timeNow(), status !== undefined && { status }];
      const url = recordedUrl(request.url(), await typedSoFar());
      const event = { at, method: request.method(), url, ...answer };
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
    recorded: (breadcrumb: Breadcrumb): Breadcrumb => recordedBreadcrumb(breadcrumb, typed.all()),
    wasHere(): void {
      if (last === undefined) {
        void opened(page.url());
      }
    },
    changedUrl(url: string): void {
      if (last === undefined || isElsewhere(url, last)) {
        void opened(url);
      }
    },
    async threw(at: number, { exception, text }: Thrown): Promise<void> {
      if (!isRecorded("pageErrors")) {
        return;
      }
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
