import type { Page, Request, Response } from "playwright-core";

import { withoutQuery } from "../core/address.ts";
import { timeNow } from "../core/annotation.ts";
import { messageWithoutContent, withoutTyped } from "../core/page-error.ts";
import type { Happened } from "../core/recent.ts";
import type { Thrown } from "./protocol.ts";

const givenUpByPage = "net::ERR_ABORTED";

interface Given {
  readonly tell: (happened: Happened) => void;
  readonly typedNow: () => Promise<string[]>;
}
export function watchPage(page: Page, { tell, typedNow }: Given) {
  let last: string | undefined;

  function opened(address: string): void {
    last = withoutQuery(address);
    if (last !== "about:blank") {
      tell({ name: "actions", event: { at: timeNow(), action: "open", address: last } });
    }
  }
  async function tellFailed(request: Request, status?: number): Promise<void> {
    if (/^https?:/.test(request.url())) {
      const [at, answer] = [timeNow(), status !== undefined && { status }];
      const address = withoutTyped(withoutQuery(request.url()), await typedNow());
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
    wasHere(): void {
      if (last === undefined) {
        opened(page.url());
      }
    },
    changedAddress(address: string): void {
      if (withoutQuery(address) !== last) {
        opened(address);
      }
    },
    async threw(at: number, { exception, text }: Thrown): Promise<void> {
      const said = exception?.description ?? String(exception?.value ?? text);
      const message = messageWithoutContent(withoutTyped(said, await typedNow()));
      tell({ name: "pageErrors", event: { at: new Date(at).toISOString(), message } });
    },
    stop(): void {
      page.off("response", answered);
      page.off("requestfailed", failed);
    },
  };
}
