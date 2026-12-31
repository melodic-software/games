import { aboutOf, pageOf } from "../../core/about.ts";
import type { Arrival, Delivery } from "../../core/deliver.ts";
import { picturesOf, snapshotsOf } from "../../core/files.ts";
import type { Comment, Reply } from "../../core/generated/feedback-log.ts";
import { threadIdOf } from "../../core/log.ts";
import type { WaitingBatch } from "../../core/query.ts";
import { wordsOf } from "../../core/words.ts";
import type { Parted } from "../storage/on-the-way.ts";
import type { Attach, Attached } from "./attach.ts";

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

interface Pictures {
  readonly attach: Attach;
  readonly parted: Parted;
  readonly isAutomatic: () => boolean;
}
interface Entry {
  readonly id: string;
  readonly message: string;
  readonly attachments?: Attached["attachments"];
}

/** The service that writes each comment into an issue. It takes one for each request, so a failure repeats only that one. */
export function intake(
  { endpoint, repository, target }: Intake,
  { attach, parted, isAutomatic }: Pictures,
): Delivery {
  let bytesOnTheWay = 0;

  const bodyOf = (entry: Entry): string =>
    JSON.stringify({
      repository,
      ...(target !== undefined && { targetNumber: target }),
      ...entry,
    });
  const fits = (body: string): boolean => bytesOnTheWay + sizeOf(body) <= mostBytesToOutlive;

  async function post(entry: Entry, signal: AbortSignal): Promise<Arrival> {
    const body = bodyOf(entry);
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
        signal,
      });
      return await arrivalOf(response);
    } catch {
      return { is: "unknown" };
    } finally {
      bytesOnTheWay -= counted;
    }
  }

  // Why: the words matter most, so a service that takes no pictures still gets them.
  async function sendWhole(batch: WaitingBatch, signal: AbortSignal): Promise<Arrival> {
    const { attachments, leftOut } = await attach(batch.items[0]);
    if (attachments.length > 0) {
      const arrival = await post({ ...wordsIn(batch, missing(leftOut)), attachments }, signal);
      if (arrival.is !== "refused") {
        return arrival.is === "taken" ? { ...arrival, hasLeftOut: leftOut > 0 } : arrival;
      }
    }
    const all = attachments.length + leftOut;
    const arrival = await post(wordsIn(batch, missing(all)), signal);
    return arrival.is === "taken" ? { ...arrival, hasLeftOut: all > 0 } : arrival;
  }
  async function sendParted(batch: WaitingBatch, signal: AbortSignal): Promise<Arrival> {
    const words = await post(wordsIn(batch, picturesFollow), signal);
    if (words.is !== "taken") {
      return words;
    }
    const [item] = batch.items;
    const { attachments, leftOut } = await attach(item);
    const said = [`Pictures for ${nameOf(item)}`, ...missing(leftOut)];
    const entry = { id: `${idOf(batch)}-pictures`, message: said.join("\n"), attachments };
    const pictures = attachments.length > 0 ? await post(entry, signal) : words;
    if (pictures.is !== "taken" && pictures.is !== "refused") {
      return pictures;
    }
    parted.delete(batch.id);
    return { is: "taken", hasLeftOut: leftOut > 0 || pictures.is === "refused" };
  }

  return {
    outlivesPage: (batch) => fits(bodyOf(wordsIn(batch, picturesFollow))),
    async send(batch, isLeaving) {
      // Why: a second window may send it when this time is over, so both requests share it.
      const signal = AbortSignal.timeout(patienceMilliseconds);
      const [item] = batch.items;
      if (picturesOf(item).length === 0) {
        // Why: each snapshot then has a picture, unless the page could not be drawn.
        const hasLeftOut = isAutomatic() && snapshotsOf(item).length > 0;
        const arrival = await post(wordsIn(batch, hasLeftOut ? noPicture : []), signal);
        return arrival.is === "taken" ? { ...arrival, hasLeftOut } : arrival;
      }
      if (isLeaving) {
        parted.add(batch.id);
      }
      return parted.has(batch.id) ? sendParted(batch, signal) : sendWhole(batch, signal);
    },
  };
}

const noPicture = ["There is no picture of the page."];
const picturesFollow = ["Its pictures follow in an entry of their own."];
const missing = (count: number): readonly string[] =>
  count > 0 ? [`Pictures that are missing here: ${count}`] : [];
const idOf = ({ id }: WaitingBatch): string => id.replace(/^urn:uuid:/, "");
const wordsIn = (batch: WaitingBatch, notes: readonly string[] = []): Entry => ({
  id: idOf(batch),
  ...tell(batch.items[0], notes),
});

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
function tell(item: Comment | Reply, notes: readonly string[]) {
  const words = wordsOf(item).trim();
  const context = [...contextOf(item), ...notes].join("\n");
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

const nameOf = (item: Comment | Reply): string =>
  item.motivation === "replying"
    ? `reply ${shortId(item.id)}`
    : `comment ${shortId(threadIdOf(item))}`;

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
