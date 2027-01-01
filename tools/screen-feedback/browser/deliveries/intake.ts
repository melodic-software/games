import { aboutOf, pageOf } from "../../core/about.ts";
import { type Item, isResponse } from "../../core/annotation.ts";
import { kindOf } from "../../core/comment-kind.ts";
import { type Arrival, type Delivery, patienceMilliseconds } from "../../core/deliver.ts";
import { type Browser, detailsOf } from "../../core/details.ts";
import { lostPicturesIn, picturesOf } from "../../core/files.ts";
import type {
  Comment,
  Reply,
  Response as SentResponse,
} from "../../core/generated/feedback-log.ts";
import { threadIdOf } from "../../core/log.ts";
import { suggestedEditsOf } from "../../core/suggested-edit.ts";
import { textOf } from "../../core/text.ts";
import { withoutValues } from "../../core/url.ts";
import { valueChangesOf } from "../../core/value-changes.ts";
import type { Parted } from "../storage/on-the-way.ts";
import type { Attach, Attached } from "./attach.ts";

type Waiting = Parameters<Delivery["send"]>[0];
interface Service {
  readonly endpoint: string;
  readonly repository: string;
}
export type Intake = Service &
  ({ readonly kind: "new-issue" } | { readonly kind: "issue"; readonly issueNumber: number });

const refusedHere: readonly number[] = [400, 413, 422];
const unauthorizedHere: readonly number[] = [401, 403];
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

export function intake(given: Intake, { attach, parted }: Pictures): Delivery {
  const { endpoint, repository } = given;
  const target = given.kind === "issue" && { targetNumber: given.issueNumber };
  let bytesOnTheWay = 0;

  const bodyOf = (entry: Entry): string => JSON.stringify({ repository, ...target, ...entry });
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
      return { status: "unknown" };
    } finally {
      bytesOnTheWay -= counted;
    }
  }

  async function sendText(one: Waiting, leftOut: number, signal: AbortSignal): Promise<Arrival> {
    const arrival = await post(textIn(one, missing(leftOut)), signal);
    return arrival.status === "accepted" ? { ...arrival, hasLeftOut: leftOut > 0 } : arrival;
  }
  async function sendWhole(one: Waiting, signal: AbortSignal): Promise<Arrival> {
    const { item } = one;
    const { attachments, leftOut: tooMany } = await attach(item);
    const leftOut = tooMany + lostPicturesIn(item);
    if (attachments.length > 0) {
      const arrival = await post({ ...textIn(one, missing(leftOut)), attachments }, signal);
      if (arrival.status !== "refused") {
        return arrival.status === "accepted" ? { ...arrival, hasLeftOut: leftOut > 0 } : arrival;
      }
    }
    return sendText(one, attachments.length + leftOut, signal);
  }
  async function sendParted(one: Waiting, signal: AbortSignal): Promise<Arrival> {
    const text = await post(textIn(one, picturesFollow), signal);
    if (text.status !== "accepted") {
      return text;
    }
    const { item } = one;
    const { attachments, leftOut: tooMany } = await attach(item);
    const leftOut = tooMany + lostPicturesIn(item);
    const said = [`Pictures for ${nameOf(item)}`, ...missing(leftOut)];
    const entry = { id: `${idOf(one)}-pictures`, message: said.join("\n"), attachments };
    const screenshots = attachments.length > 0 ? await post(entry, signal) : text;
    if (screenshots.status !== "accepted" && screenshots.status !== "refused") {
      return screenshots;
    }
    parted.delete(one.id);
    return { status: "accepted", hasLeftOut: leftOut > 0 || screenshots.status === "refused" };
  }

  return {
    outlivesPage: (one) => fits(bodyOf(textIn(one, picturesFollow))),
    async send(one, isLeaving) {
      const signal = AbortSignal.timeout(patienceMilliseconds);
      const { item } = one;
      if (picturesOf(item).length === 0) {
        return sendText(one, lostPicturesIn(item), signal);
      }
      if (isLeaving) {
        parted.add(one.id);
      }
      return parted.has(one.id) ? sendParted(one, signal) : sendWhole(one, signal);
    },
  };
}

const picturesFollow = ["Its pictures follow in an entry of their own."];
const missing = (count: number): readonly string[] =>
  count > 0 ? [`Pictures that are missing here: ${count}`] : [];
const idOf = ({ id }: Waiting): string => id.replace(/^urn:uuid:/, "");
const textIn = (one: Waiting, notes: readonly string[] = []): Entry => ({
  id: idOf(one),
  ...tell(one, notes),
});

async function arrivalOf(response: Response): Promise<Arrival> {
  const { status, headers, type } = response;
  if (type === "opaqueredirect" || unauthorizedHere.includes(status)) {
    return { status: "unauthorized" };
  }
  if (refusedHere.includes(status)) {
    return { status: "refused" };
  }
  const retryAfter = timeToGoOn(headers.get("retry-after"));
  if (status === 429 || (status === 503 && retryAfter !== undefined)) {
    return { status: "rate-limited", ...(retryAfter !== undefined && { retryAfter }) };
  }
  await response.json();
  return { status: response.ok ? "accepted" : "unknown" };
}

function timeToGoOn(said: string | null): string | undefined {
  const seconds = Number(said ?? Number.NaN);
  const time = Number.isNaN(seconds) ? Date.parse(said ?? "") : Date.now() + seconds * 1000;
  return time > Date.now() && time < latestTimeOfADate ? new Date(time).toISOString() : undefined;
}

const snapshotOf = ({ target: [{ state }] }: Comment) =>
  typeof state === "object" ? state["sf:snapshot"] : undefined;

function tell({ item, request: asked }: Waiting, notes: readonly string[]) {
  const about = asked ?? shortId(threadIdOf(item));
  return isResponse(item) ? tellResponse(item, about, notes) : tellWords(item, about, notes);
}
function tellResponse(item: SentResponse, request: string, notes: readonly string[]) {
  const context = [
    `Response ${shortId(item.id)} to request ${request}`,
    ...changeOf(item),
    ...notes,
  ];
  const said = item["sf:status"] === "withdrawn" ? { withdrawn: true } : item["sf:response"];
  return { message: [JSON.stringify({ request, ...said }), context.join("\n")].join("\n\n") };
}
function tellWords(item: Comment | Reply, about: string, notes: readonly string[]) {
  const suggestedEdits = suggestedEditsOf(item).map(({ from, to }) =>
    to === "" ? `Suggested edit: remove "${from}"` : `Suggested edit: "${from}" to "${to}"`,
  );
  const values = valueChangesOf(item).map(
    ({ label, from, to }) => `Change "${label}" from ${from} to ${to}`,
  );
  const text = [textOf(item).trim(), ...suggestedEdits, ...values].filter(Boolean).join("\n");
  const context = [...contextOf(item, about), ...notes].join("\n");
  const message = [text, context].filter(Boolean).join("\n\n");
  if (item.motivation === "replying") {
    return { message };
  }
  const { viewport: size } = snapshotOf(item) ?? {};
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
function contextOf(item: Comment | Reply, name: string): string[] {
  const change = changeOf(item);
  if (item.motivation === "replying") {
    const step = item["sf:step"];
    return step === undefined
      ? [`Reply ${shortId(item.id)} to comment ${name}`, ...change]
      : [`Question ${shortId(item.id)} about step "${step}" of request ${name}`, ...change];
  }
  const { version, scroll } = snapshotOf(item) ?? {};
  const { browser, pageState } = detailsOf(item);
  const kind = kindOf(item);
  return [
    `Comment ${name}`,
    ...change,
    ...(kind === undefined ? [] : [`Kind: ${kind}`]),
    `About: ${aboutOf(item, noCallouts)}`,
    ...(version === undefined ? [] : [`Version: ${version}`]),
    ...(scroll && (scroll.x || scroll.y) ? [`Scrolled: ${scroll.x}, ${scroll.y}`] : []),
    ...(pageState ? [`State: ${pageState.description}`] : []),
    ...(browser ? [`Browser: ${browserInText(browser)}`] : []),
  ];
}

const browserInText = ({ colorScheme, zoom, reducedMotion, graphics, ...one }: Browser): string =>
  [
    ...[one.name, one.platform, one.language, colorScheme],
    ...(zoom === undefined ? [] : [`zoom ${zoom} %`]),
    ...(reducedMotion ? ["reduced motion"] : []),
    ...(graphics === undefined ? [] : [graphics]),
  ].join(", ");

function pathOf(page: string): string {
  const { pathname, search, hash } = new URL(page);
  return `${pathname}${search}${hash}`
    .replace(/%(?![\da-f]{2})|[^\w.~:/?#[\]@!$&'()*+,;=%-]/gi, encodeURIComponent)
    .replace(/(?<=[/?#])\.\.(?=[/?#]|$)/g, "%2E%2E");
}
