import type { Browser } from "playwright-core";

import type { PageSteps } from "./generated/page-steps.ts";
import { refuseWithoutPort, savesOnServer, startServer, waitForAnswer } from "./page-server.ts";
import { type OpenPage, type Visit, type VisitOrders, visitPage } from "./page-visit.ts";
import { refuseRepeatedNames } from "./steps.ts";
import type { Browsers } from "./with-browsers.ts";

/** What every tool that opens a page is asked, in the words of its description. */
export interface GivenVisits {
  readonly url: string;
  readonly serve?: string;
  readonly steps?: PageSteps;
  readonly wait: number;
  readonly patience: number;
}
export interface VisitRequest extends VisitOrders {
  readonly url: string;
  /** Starts the server of the page. Left out, the page is served already. */
  readonly serve: string | undefined;
}
interface Plan<Planned extends Visit> {
  readonly request: VisitRequest;
  readonly browsers: Browsers;
  readonly mostOpenPages: number;
  readonly look: (open: OpenPage, visit: Planned) => Promise<void>;
}
type Serve = (whileServed: (url: string) => Promise<string[]>) => Promise<string[]>;

const secondMilliseconds = 1000;

export async function prepareRequest(given: GivenVisits): Promise<VisitRequest> {
  const { url, serve, steps, wait, patience } = given;
  const request = {
    url,
    serve,
    steps: steps?.steps ?? [],
    waitMilliseconds: wait,
    patienceMilliseconds: patience * secondMilliseconds,
  };
  refuseRepeatedNames(request.steps);
  refuseWithoutPort(url, serve);
  if (serve === undefined) {
    await waitForAnswer(url, AbortSignal.timeout(request.patienceMilliseconds));
  }
  return request;
}

function serverFor({ serve, ...request }: VisitRequest, cleanUp: AsyncDisposableStack): Serve {
  if (serve === undefined) {
    return (work) => work(request.url);
  }
  return async (work) => {
    await using server = await startServer({ ...request, serve }, cleanUp);
    const errors = (await server.waitUntilReady()) ? await work(server.url) : [];
    return [server.describeProblem() ?? [], errors].flat().map(server.withoutPort);
  };
}

/** Visits a page once for each entry. Answers with all errors in the order of the visits, each once. */
export async function visitAll<Planned extends Visit>(
  visits: readonly Planned[],
  { request, browsers, mostOpenPages, look }: Plan<Planned>,
): Promise<string[]> {
  const serve = serverFor(request, browsers.cleanUp);

  async function visitInTurn(serveOne: Serve): Promise<string[]> {
    const waiting = [...visits.entries()];
    const errors: string[][] = [];
    const visitOneByOne = async (): Promise<void> => {
      let browser: Browser | undefined;
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        const [index, visit] = next;
        errors[index] = await serveOne(async (url) => {
          browser ??= await browsers.openBrowser();
          return visitPage({ browser, url, visit }, request, (open) => look(open, visit));
        });
      }
    };
    const together = Math.min(mostOpenPages, visits.length);
    await Promise.all(Array.from({ length: together }, visitOneByOne));
    return errors.flat();
  }

  const errors = savesOnServer(request.serve)
    ? await visitInTurn(serve)
    : await serve((url) => visitInTurn((visitOne) => visitOne(url)));
  return [...new Set(errors)];
}
