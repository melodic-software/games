import type { Browser } from "playwright-core";

import type { PageSteps } from "./generated/page-steps.ts";
import {
  refuseWithoutPort,
  savesOnServer,
  secondMilliseconds,
  startServer,
  waitForAnswer,
} from "./page-server.ts";
import {
  type OpenPage,
  type Visit,
  type VisitOrders,
  visitPage,
  withoutVariant,
} from "./page-visit.ts";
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
export interface NamedVisit extends Visit {
  /** What people call this variant. Its errors begin with it. */
  readonly name?: string;
}
interface Plan<Planned extends NamedVisit> {
  readonly request: VisitRequest;
  readonly browsers: Browsers;
  readonly mostOpenPages: number;
  readonly look: (open: OpenPage, visit: Planned) => Promise<void>;
}
type Serve = (whileServed: (url: string) => Promise<string[]>) => Promise<string[]>;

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
    return [(await server.describeProblem()) ?? [], errors].flat().map(server.withoutPort);
  };
}

function tellOnce(visits: readonly NamedVisit[], errors: readonly string[][]): string[] {
  const seenIn = new Map<string, Set<string>>();
  for (const [index, { name }] of visits.entries()) {
    for (const error of errors[index] ?? []) {
      seenIn.set(error, new Set([...(seenIn.get(error) ?? []), name ?? []].flat()));
    }
  }
  const everyName = new Set(visits.flatMap(({ name }) => name ?? []));
  return [...seenIn].map(([error, names]) =>
    names.size === everyName.size ? error : `${[...names].join(", ")}: ${error}`,
  );
}

/** Visits a page once for each entry. Answers with all errors in the order of the visits, each once. */
export async function visitAll<Planned extends NamedVisit>(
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
          const found = await visitPage({ browser, url, visit }, request, (open) =>
            look(open, visit),
          );
          return visit.name ? found.map((error) => withoutVariant(error, url, visit)) : found;
        });
      }
    };
    const together = Math.min(mostOpenPages, visits.length);
    await Promise.all(Array.from({ length: together }, visitOneByOne));
    return tellOnce(visits, errors);
  }

  const errors = savesOnServer(request.serve)
    ? await visitInTurn(serve)
    : await serve((url) => visitInTurn((visitOne) => visitOne(url)));
  return [...new Set(errors)];
}
