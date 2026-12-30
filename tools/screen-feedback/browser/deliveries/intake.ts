import { aboutOf, pageOf } from "../../core/about.ts";
import type { Arrival, Delivery } from "../../core/deliver.ts";
import type { Comment, Reply } from "../../core/generated/feedback-log.ts";
import { threadIdOf } from "../../core/log.ts";
import type { WaitingBatch } from "../../core/query.ts";
import { wordsOf } from "../../core/words.ts";

export interface Intake {
  readonly endpoint: string;
  readonly repository: string;
  readonly target?: number;
}

/** Whoever has no answer by then can ask again. */
export const patienceMilliseconds = 30_000;
const refusedHere: readonly number[] = [400, 413, 422];
const deniedHere: readonly number[] = [401, 403];
// Why: no date can be later.
const latestTime = 8.64e15;
// Why: a browser refuses more than 64 KiB in all requests together that may outlive their page.
const mostBytesToOutlive = 60_000;

const sizeOf = (body: string): number => new TextEncoder().encode(body).length;

/** The service that writes each comment into an issue. It takes one for each request, so a failure repeats only that one. */
export function intake({ endpoint, repository, target }: Intake): Delivery {
  let bytesOnTheWay = 0;

  function bodyOf({ id, items: [item] }: WaitingBatch): string {
    const about = { repository, ...(target !== undefined && { targetNumber: target }) };
    const said = { id: id.replace(/^urn:uuid:/, ""), ...about, ...tell(item) };
    return JSON.stringify(said);
  }
  const fits = (body: string): boolean => bytesOnTheWay + sizeOf(body) <= mostBytesToOutlive;

  return {
    outlivesPage: (batch) => fits(bodyOf(batch)),
    async send(batch) {
      const body = bodyOf(batch);
      const keepalive = fits(body);
      const counted = keepalive ? sizeOf(body) : 0;
      bytesOnTheWay += counted;
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body,
          keepalive,
          // Why: where a sign-in has ended, the way leads to a page elsewhere, and nobody could follow it from here.
          redirect: "manual",
          signal: AbortSignal.timeout(patienceMilliseconds),
        });
        return await arrivalOf(response);
      } catch {
        return { is: "unknown" };
      } finally {
        bytesOnTheWay -= counted;
      }
    },
  };
}

async function arrivalOf(response: Response): Promise<Arrival> {
  const { status, headers, type } = response;
  if (type === "opaqueredirect" || deniedHere.includes(status)) {
    return { is: "denied" };
  }
  if (refusedHere.includes(status)) {
    return { is: "refused" };
  }
  const until = timeToGoOn(headers.get("retry-after"));
  if (status === 429 || (status === 503 && until !== undefined)) {
    return { is: "full", ...(until !== undefined && { until }) };
  }
  // Why: a host without this service answers with a page of its own, and says that all is well.
  await response.json();
  return { is: response.ok ? "taken" : "unknown" };
}

function timeToGoOn(said: string | null): string | undefined {
  const seconds = Number(said ?? Number.NaN);
  const time = Number.isNaN(seconds) ? Date.parse(said ?? "") : Date.now() + seconds * 1000;
  return time > Date.now() && time < latestTime ? new Date(time).toISOString() : undefined;
}

const snapshotOf = ({ target: [{ state }] }: Comment) =>
  typeof state === "object" ? state["sf:snapshot"] : undefined;

// Why: the service cuts what is too long at the end, so the words of the person come first.
function tell(item: Comment | Reply) {
  const words = wordsOf(item).trim();
  const context = contextOf(item).join("\n");
  const message = [words, context].filter(Boolean).join("\n\n");
  if (item.motivation === "replying") {
    return { message };
  }
  const { window: size } = snapshotOf(item) ?? {};
  return {
    message,
    pagePath: pathOf(pageOf(item)),
    ...(size && { viewport: `${size.width}x${size.height}` }),
  };
}
const shortId = (id: string): string => id.slice(-12);

function contextOf(item: Comment | Reply): string[] {
  const name = shortId(threadIdOf(item));
  const isWithdrawn = item["sf:status"] === "withdrawn";
  const isChange = item.modified !== undefined && !isWithdrawn;
  const change = [
    ...(isWithdrawn ? ["The person has withdrawn this."] : []),
    ...(isChange ? ["This replaces what was sent before under the same name."] : []),
  ];
  if (item.motivation === "replying") {
    return [`Reply ${shortId(item.id)} to comment ${name}`, ...change];
  }
  const { version } = snapshotOf(item) ?? {};
  return [
    `Comment ${name}`,
    ...change,
    `About: ${aboutOf(item)}`,
    ...(version === undefined ? [] : [`Version: ${version}`]),
  ];
}

// Why: the service refuses a path with any other letter in it, or with a part "..", and with it the comment.
function pathOf(page: string): string {
  const { pathname, search, hash } = new URL(page);
  return `${pathname}${search}${hash}`
    .replace(/%(?![\da-f]{2})|[^\w.~:/?#[\]@!$&'()*+,;=%-]/gi, encodeURIComponent)
    .replace(/(?<=[/?#])\.\.(?=[/?#]|$)/g, "%2E%2E");
}
