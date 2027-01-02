import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { addressOnLinux } from "@melodic-software/browser-launcher/windows-host.ts";

import { aboutPlace, pageOf } from "#core/about.ts";
import { newBatch } from "#core/annotation.ts";
import { originOf } from "#core/compose.ts";
import type { PlaceState } from "#core/contracts.ts";
import { type NoScreenshot, snapshotsOf } from "#core/files.ts";
import type { Comment, LogEvent, Snapshot, Target } from "#core/generated/feedback-log.ts";
import { emptyState, isAboutRequest, merge } from "#core/log.ts";
import { WrongRequest } from "#core/mistake.ts";
import { calloutsIn, ownKindOf } from "#core/own-targets.ts";
import { Refused } from "#core/refused.ts";
import { readSelectors, type Selectors, thingsOf } from "#core/selectors.ts";
import { hasHiddenParts, withoutSecrets } from "#core/url.ts";

import { callerFolder } from "../../caller-folder.ts";
import { whyNoScreenshot } from "../../for-agent/for-agent.ts";
import { nextOf } from "../../for-agent/hints.ts";
import { keyOf } from "../../from-caller.ts";
import { done, type Failed, type Response, reasonOf, refusal } from "../../responses.ts";
import type { SessionForCommand, SliceCommand } from "../../slice-command.ts";
import type { SignIn } from "../../window.ts";
import { openHeadlessPage } from "./headless-page.ts";

export interface FindRequest {
  readonly word: "find";
  readonly comment: string;
  readonly screenshot?: string;
}
type HeadlessPage = Awaited<ReturnType<typeof openHeadlessPage>>;
type Seen = Partial<Snapshot["sf:snapshot"]>;
type Marked = Pick<Target, "source" | "selector" | "scope" | "sf:covers">;

function whatIsMissing(url: string, { viewport, browser }: Seen, signIn: SignIn | undefined) {
  const isMotionKnown = browser?.reducedMotion !== undefined;
  return [
    "State of the application: what the person had opened, chosen or typed since the page was loaded. The breadcrumbs of the comment say how they came there.",
    "Scroll position: not recorded.",
    ...(isMotionKnown ? [] : ["Whether the person wants reduced motion: not recorded."]),
    "Forced colors, such as a contrast theme of the system: not recorded. If the person uses them, the page looked different there.",
    ...(browser
      ? [
          `Browser: the person had ${browser.name} on ${browser.platform}, this is Chromium here, so letters can look different.`,
        ]
      : ["Colors and language of the browser: not recorded with this comment."]),
    ...(viewport ? [] : ["Size of the viewport: not recorded with this comment."]),
    ...(signIn ? [] : ["Sign-in: no window of this tool is open to copy it from."]),
    ...(hasHiddenParts(url) ? ["Secrets in the URL: not recorded."] : []),
  ];
}

function eventsFor(comment: Comment, events: readonly LogEvent[]): LogEvent[] {
  const { "sf:status": _withdrawn, ...shown } = comment;
  const own = new Set([...calloutsIn(comment), ...comment.target.map(({ source }) => source)]);
  const callouts = events.findLast(
    (event) => event.type === "callouts-replaced" && event.callouts.some(({ id }) => own.has(id)),
  );
  return [
    ...(callouts ? [callouts] : []),
    { type: "sent", batch: newBatch([shown], comment.modified ?? comment.created) },
  ];
}
function movedTo<What>(what: What, from: string, to: string): What {
  const inText = (url: string): string => JSON.stringify(url.replace(/[?#].*/, "")).slice(1, -1);
  return JSON.parse(JSON.stringify(what).replaceAll(inText(from), () => inText(to)));
}

async function thingsNow(page: HeadlessPage, marked: Marked) {
  const { source, scope } = marked;
  const [frame, ...more] = typeof scope === "object" ? scope.toReversed() : [];
  const all = ownKindOf(marked) || more.length > 0 ? [] : thingsOf(marked);
  const now = await page.thingsAt(all, frame && readSelectors(frame.selector).path);
  const was = (selector: Selectors): string => aboutPlace({ source, selector });
  return all.map((selector, at) => ({ was: was(selector), now: now[at] ?? null }));
}
async function placesNow(page: HeadlessPage, comment: Comment) {
  const marked = comment.target.filter(({ selector }) => selector !== undefined);
  async function lookAt(target: Target) {
    const from = originOf(comment, target);
    const [things, begin] = await Promise.all([
      thingsNow(page, target),
      from && thingsNow(page, from),
    ]);
    return { mark: aboutPlace(target), ...(begin && { from: begin }), things };
  }
  async function goToEach(): Promise<ReadonlyMap<string, PlaceState>> {
    const states = new Map<string, PlaceState>();
    for (const { id } of marked.toReversed()) {
      states.set(id, await page.goTo(id));
    }
    return states;
  }
  const [states, looks] = await Promise.all([goToEach(), Promise.all(marked.map(lookAt))]);
  return looks.map((look, at) => ({ state: states.get(marked[at]?.id ?? ""), ...look }));
}
async function keepScreenshot(page: HeadlessPage, path: string) {
  try {
    writeFileSync(path, await page.picture(true), { flag: "wx" });
    return { screenshot: path };
  } catch (error) {
    if (error instanceof Refused) {
      return { noScreenshot: whyNoScreenshot[error.about as NoScreenshot] };
    }
    throw error;
  }
}

async function find(
  { comment: key, screenshot }: FindRequest,
  { now, window }: SessionForCommand,
): Promise<Response> {
  const { events, numberedComments, tell } = await now();
  const thread = merge(emptyState, events).threads.get(tell.idOf(key) ?? "");
  if (!thread || isAboutRequest(thread)) {
    return refusal(`No comment ${key} was sent.`, ["comments"]);
  }
  const { comment } = thread;
  const seen: Seen = snapshotsOf(comment)[0]?.["sf:snapshot"] ?? {};
  const recorded = seen.url ?? pageOf(comment);
  const shown = window.url();
  const original = shown && withoutSecrets(shown) === recorded ? shown : recorded;
  const url = addressOnLinux(original);
  const signIn = await window.signInAt(original);
  await using cleanUp = new AsyncDisposableStack();
  try {
    const given = movedTo(eventsFor(comment, events), original, url);
    const wanted = { url, seen, signIn, events: given, numberedComments };
    const page = await openHeadlessPage(await window.scripts, wanted, cleanUp);
    const places = await placesNow(page, movedTo(comment, original, url));
    return done(
      {
        comment: key,
        restored: {
          page: recorded,
          ...(seen.viewport && { viewport: seen.viewport }),
          ...(seen.browser && {
            colorScheme: seen.browser.colorScheme,
            language: seen.browser.language,
            ...(seen.browser.reducedMotion !== undefined && {
              reducedMotion: seen.browser.reducedMotion,
            }),
          }),
          ...(signIn && { signIn: signIn.stored ? ["cookies", "storage"] : ["cookies"] }),
        },
        notRestored: whatIsMissing(original, seen, signIn),
        places,
        ...(screenshot !== undefined && (await keepScreenshot(page, screenshot))),
      },
      ...nextOf(tell),
    );
  } catch (error) {
    const reason = reasonOf(error as Failed);
    return refusal(
      `The view was not brought back: ${reason}`,
      undefined,
      (error as Failed).exitCode,
    );
  }
}

export const findCommand: SliceCommand<FindRequest> = {
  word: "find",
  most: 1,
  help: `  screen-feedback find <comment> [--screenshot <new file>]
      Opens the page of a comment again, in a headless browser of its own, and looks for the marks.
      Nothing happens in the window of the person. Use it after a change, or when "place" says that
      a place is gone or uncertain. It takes the size of the viewport, colors and language from the
      comment, and a copy of the sign-in from the window of the person. "notRestored" says what
      cannot come back, such as what the person had opened or typed.
      Each of "places" is one mark, with its "state": shown; hidden, it is there but nobody can see
      it; unsure, the page has changed and another thing can stand there now; gone. "was" is what
      was marked, "now" the selectors that fit now, or null. An arrow has "from" as well.
      --screenshot stores a PNG with the marks, at the first one: compare it with "screenshots".`,
  parse([comment], { screenshot }) {
    const path = screenshot === undefined ? undefined : resolve(callerFolder, screenshot);
    if (path !== undefined && existsSync(path)) {
      throw new WrongRequest(`${path} is there already. Name a new file.`);
    }
    return {
      word: "find",
      comment: keyOf(comment),
      ...(path !== undefined && { screenshot: path }),
    };
  },
  run: find,
};
