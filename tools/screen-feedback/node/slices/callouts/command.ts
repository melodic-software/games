import { letterOf, type NewCallout } from "#core/callout.ts";
import { stateOfControl } from "#core/controls.ts";
import type { Selectors } from "#core/selectors.ts";
import { withoutSecrets } from "#core/url.ts";
import type { Described } from "#core/wire.ts";

import { nextOf } from "../../for-agent/hints.ts";
import { readFrom, required, urlOf } from "../../from-caller.ts";
import { done, type Response, refusal } from "../../responses.ts";
import type { SessionForCommand, SliceCommand } from "../../slice-command.ts";
import {
  aboutVerdict,
  exampleOfCallout,
  exampleOfNote,
  readCallouts,
  selectorsIn,
  type WrittenCallout,
} from "./read-callouts.ts";

export interface CalloutsRequest {
  readonly word: "callouts";
  readonly callouts: readonly WrittenCallout[];
  readonly page?: string;
}
interface PageFor {
  readonly url: string;
  readonly isOpen: boolean;
  readonly canLookIn: boolean;
}

const patienceMilliseconds = 2000;
const notes = {
  notLookedFor:
    "The page is not open now, so nobody has looked for the places. The person sees the callouts when it is opened.",
  cannotLook:
    "The page is open in a browser that this tool did not start, so nobody has looked for the places. The person sees the callouts now.",
  hidden:
    'The callouts are hidden by the setting "controls.callouts", so the person sees none of them.',
  notFound:
    "Nothing on the page fits, or several things do. Name one thing with selector, quote or both, and give the whole list again.",
} as const;

function pageFor(
  { window, ordinary, urlNow }: SessionForCommand,
  wanted = urlNow(),
): PageFor | undefined {
  if (wanted === undefined) {
    return undefined;
  }
  const canLookIn = wanted === window.url() || window.isAt(wanted);
  const url = canLookIn ? (window.url() ?? wanted) : wanted;
  return { url, canLookIn, isOpen: canLookIn || ordinary.isAt(wanted) };
}
async function framesOf(
  written: readonly WrittenCallout[],
  { canLookIn }: PageFor,
  { window }: SessionForCommand,
): Promise<{ frames: NewCallout["within"][] } | { unknownFrame: string }> {
  const frames: NewCallout["within"][] = [];
  for (const { frame } of written) {
    const within = frame !== undefined && canLookIn ? await window.frameAt(frame) : undefined;
    if (frame !== undefined && !within) {
      return { unknownFrame: frame };
    }
    frames.push(within);
  }
  return { frames };
}
async function thingsOf(
  written: readonly WrittenCallout[],
  { window }: SessionForCommand,
): Promise<Described> {
  const found: (Selectors | null)[] = written.map(() => null);
  const inFrames = Map.groupBy(written.entries(), ([, { frame }]) => frame);
  await Promise.all(
    [...inFrames].map(async ([frame, all]) => {
      const selectors = all.map(([, one]) => selectorsIn(one));
      const lookup = { frame, patience: patienceMilliseconds };
      const described = await window.thingsAt(selectors, lookup);
      all.forEach(([index], place) => {
        found[index] = described[place] ?? null;
      });
    }),
  );
  return found;
}
async function show(
  { callouts: written, page: wanted }: CalloutsRequest,
  session: SessionForCommand,
): Promise<Response> {
  const page = pageFor(session, wanted);
  if (page === undefined) {
    return refusal("No page is open. Open it first, or name it with --page.", ["comments"]);
  }
  const { url, canLookIn, isOpen } = page;
  const framed = await framesOf(written, page, session);
  if ("unknownFrame" in framed) {
    return refusal(
      `The page that is shown has no frame "${framed.unknownFrame}". A callout in a frame needs its page open in the window of this tool. Nothing was stored.`,
      ["open", withoutSecrets(url)],
    );
  }
  const found = canLookIn ? await thingsOf(written, session) : [];
  const given = written.map((one, index): NewCallout => {
    const { selector: _path, quote: _quote, frame: _frame, ...said } = one;
    const within = framed.frames[index];
    const selectors = canLookIn ? found[index] : selectorsIn(one);
    return { ...said, ...(selectors && { selectors }), ...(within && { within }) };
  });
  await session.agent.showCallouts(withoutSecrets(url), given);
  const told = written.map(({ selector, quote, recommendation }, index) => ({
    callout: letterOf(index),
    kind: recommendation ? "recommendation" : "note",
    ...(selector !== undefined && { selector }),
    ...(quote !== undefined && { quote }),
  }));
  const notFound = canLookIn ? told.filter((_, index) => found[index] === null) : [];
  const { tell } = await session.now();
  const isHidden = stateOfControl(session.settings.now().now, "callouts") === "hidden";
  const said = [
    ...(notFound.length > 0 ? [notes.notFound] : []),
    ...(canLookIn ? [] : [isOpen ? notes.cannotLook : notes.notLookedFor]),
    ...(isHidden ? [notes.hidden] : []),
  ];
  return done(
    {
      page: withoutSecrets(url),
      callouts: told,
      ...(notFound.length > 0 && { notFound }),
      ...(said.length > 0 && { note: said.join(" ") }),
      ...session.toolNow(),
    },
    ...nextOf(tell),
  );
}

export const calloutsCommand: SliceCommand<CalloutsRequest> = {
  word: "callouts",
  most: 1,
  help: `  screen-feedback callouts <file or -> [--page <url>]
      Shows callouts beside things on the page, recommendations and notes. To list what the person
      said, use "comments".
      [${exampleOfCallout},
       ${exampleOfNote}]
      They take the place of all callouts that the page had; [] takes them away. Each points to one
      thing: by a CSS "selector" that fits nothing else, by a "quote" of words that stand there
      once, or by both when the quote is all that the thing says. "frame" is the selector of the
      frame that it is in. The page is asked what stands there, so the callout stays with that thing
      when the page changes. On a page that is not open yet nobody can ask, and there a thing without
      an id needs a quote. "text" can have several lines. The evidence is folded under its labels
      and can have "links": [{"name":"WCAG 2.2","url":"https://…"}], like a note.
      ${aboutVerdict.join("\n      ")}
      Evidence without a verdict is refused.
      The answer gives each one its letter, which the person sees too, and its kind, and names those
      in "notFound" whose thing was not found. The person can comment on a callout.`,
  async parse([source], { page }) {
    const from = required(
      source,
      `Say which file, or - for what you pipe in: [${exampleOfCallout}]`,
    );
    return {
      word: "callouts",
      callouts: readCallouts(await readFrom(from)),
      ...(page && { page: urlOf(page) }),
    };
  },
  run: show,
};
