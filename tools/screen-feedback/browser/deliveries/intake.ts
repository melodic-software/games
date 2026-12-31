import { aboutOf, pageOf } from "../../core/about.ts";
import { withoutValues } from "../../core/address.ts";
import { type Item, isResponse } from "../../core/annotation.ts";
import { type Arrival, type Delivery, patienceMilliseconds } from "../../core/deliver.ts";
import { lostPicturesIn, picturesOf } from "../../core/files.ts";
import type {
  Comment,
  Reply,
  Response as SentResponse,
} from "../../core/generated/feedback-log.ts";
import { threadIdOf } from "../../core/log.ts";
import type { WaitingBatch } from "../../core/query.ts";
import { rewordingsOf } from "../../core/rewording.ts";
import { wordsOf } from "../../core/words.ts";
import type { Parted } from "../storage/on-the-way.ts";
import type { Attach, Attached } from "./attach.ts";

export interface Intake {
  readonly endpoint: string;
  readonly repository: string;
  readonly target?: number;
}

const refusedHere: readonly number[] = [400, 413, 422];
const deniedHere: readonly number[] = [401, 403];
const latestTimeOfADate = 8.64e15;
// https://fetch.spec.whatwg.org/#http-network-or-cache-fetch
const mostBytesToOutlive = 60_000;

const sizeOf = (body: string): number => new TextEncoder().encode(body).length;

interface Pictures {
  readonly attach: Attach;
  readonly parted: Parted;
}
interface Entry {
  readonly id: string;
  readonly message: string;
  readonly attachments?: Attached["attachments"];
}

export function intake(
  { endpoint, repository, target }: Intake,
  { attach, parted }: Pictures,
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

  async function sendWords(
    batch: WaitingBatch,
    leftOut: number,
    signal: AbortSignal,
  ): Promise<Arrival> {
    const arrival = await post(wordsIn(batch, missing(leftOut)), signal);
    return arrival.is === "taken" ? { ...arrival, hasLeftOut: leftOut > 0 } : arrival;
  }
  async function sendWhole(batch: WaitingBatch, signal: AbortSignal): Promise<Arrival> {
    const [item] = batch.items;
    const { attachments, leftOut: tooMany } = await attach(item);
    const leftOut = tooMany + lostPicturesIn(item);
    if (attachments.length > 0) {
      const arrival = await post({ ...wordsIn(batch, missing(leftOut)), attachments }, signal);
      if (arrival.is !== "refused") {
        return arrival.is === "taken" ? { ...arrival, hasLeftOut: leftOut > 0 } : arrival;
      }
    }
    return sendWords(batch, attachments.length + leftOut, signal);
  }
  async function sendParted(batch: WaitingBatch, signal: AbortSignal): Promise<Arrival> {
    const words = await post(wordsIn(batch, picturesFollow), signal);
    if (words.is !== "taken") {
      return words;
    }
    const [item] = batch.items;
    const { attachments, leftOut: tooMany } = await attach(item);
    const leftOut = tooMany + lostPicturesIn(item);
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
      const signal = AbortSignal.timeout(patienceMilliseconds);
      const [item] = batch.items;
      if (picturesOf(item).length === 0) {
        return sendWords(batch, lostPicturesIn(item), signal);
      }
      if (isLeaving) {
        parted.add(batch.id);
      }
      return parted.has(batch.id) ? sendParted(batch, signal) : sendWhole(batch, signal);
    },
  };
}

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
  await response.json();
  return { is: response.ok ? "taken" : "unknown" };
}

function timeToGoOn(said: string | null): string | undefined {
  const seconds = Number(said ?? Number.NaN);
  const time = Number.isNaN(seconds) ? Date.parse(said ?? "") : Date.now() + seconds * 1000;
  return time > Date.now() && time < latestTimeOfADate ? new Date(time).toISOString() : undefined;
}

const snapshotOf = ({ target: [{ state }] }: Comment) =>
  typeof state === "object" ? state["sf:snapshot"] : undefined;

function tell(item: Item, notes: readonly string[]) {
  return isResponse(item) ? tellResponse(item, notes) : tellWords(item, notes);
}
function tellResponse(item: SentResponse, notes: readonly string[]) {
  const name = `Response ${shortId(item.id)} to request ${shortId(threadIdOf(item))}`;
  const context = [name, ...changeOf(item), ...notes].join("\n");
  return { message: [JSON.stringify(item["sf:response"]), context].join("\n\n") };
}
function tellWords(item: Comment | Reply, notes: readonly string[]) {
  const rewordings = rewordingsOf(item).map(({ from, to }) =>
    to === "" ? `Remove "${from}"` : `Reword "${from}" to "${to}"`,
  );
  const words = [wordsOf(item).trim(), ...rewordings].filter(Boolean).join("\n");
  const context = [...contextOf(item), ...notes].join("\n");
  const message = [words, context].filter(Boolean).join("\n\n");
  if (item.motivation === "replying") {
    return { message };
  }
  const { window: size } = snapshotOf(item) ?? {};
  return {
    message,
    pagePath: pathOf(withoutValues(pageOf(item))),
    ...(size && { viewport: `${size.width}x${size.height}` }),
  };
}
const noCallouts: ReadonlyMap<string, string> = new Map();
const shortId = (id: string): string => id.slice(-12);

const nameOf = (item: Item): string =>
  item.motivation === "replying"
    ? `reply ${shortId(item.id)}`
    : `comment ${shortId(threadIdOf(item))}`;

function changeOf(item: Item): string[] {
  if (item["sf:status"] === "withdrawn") {
    return ["The person has withdrawn this."];
  }
  return item.modified === undefined
    ? []
    : ["This replaces what was sent before under the same name."];
}
function contextOf(item: Comment | Reply): string[] {
  const name = shortId(threadIdOf(item));
  const change = changeOf(item);
  if (item.motivation === "replying") {
    return [`Reply ${shortId(item.id)} to comment ${name}`, ...change];
  }
  const { version } = snapshotOf(item) ?? {};
  return [
    `Comment ${name}`,
    ...change,
    `About: ${aboutOf(item, noCallouts)}`,
    ...(version === undefined ? [] : [`Version: ${version}`]),
  ];
}

function pathOf(page: string): string {
  const { pathname, search, hash } = new URL(page);
  return `${pathname}${search}${hash}`
    .replace(/%(?![\da-f]{2})|[^\w.~:/?#[\]@!$&'()*+,;=%-]/gi, encodeURIComponent)
    .replace(/(?<=[/?#])\.\.(?=[/?#]|$)/g, "%2E%2E");
}
