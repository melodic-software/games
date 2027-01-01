import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import type { FeedbackRequest, Step } from "#core/generated/feedback-request.ts";
import { WrongRequest } from "#core/mistake.ts";
import { readRequest } from "#core/read-request.ts";
import type { WrittenPlace } from "#core/selectors.ts";
import { withoutSecrets } from "#core/url.ts";

import { hints, nextOf } from "../../for-agent/hints.ts";
import { readFrom, required, urlOf } from "../../from-caller.ts";
import { pageFor, thingsOf } from "../../places-on-page.ts";
import { isIdOfRequest } from "../../request-id.ts";
import { done, type Response, refusal } from "../../responses.ts";
import type { SessionForCommand, SliceCommand } from "../../slice-command.ts";

export interface ShowRequest {
  readonly word: "request";
  readonly request: FeedbackRequest;
  readonly page?: string;
}
export interface WithdrawRequest {
  readonly word: "withdraw";
  readonly request: string;
}

const schemas = dirname(
  fileURLToPath(import.meta.resolve("#schemas/feedback-request.schema.json")),
);
const whereExamplesAre = `Start from an example: feedback-request.choose, .guide or .approve in ${schemas}/examples.`;
const notes = {
  asked:
    "The person sees the request beside the page. What they answer comes with listen, like comments.",
  notShownYet: "The page is not open now. The person sees the request when it is opened.",
  missingSteps:
    "Nothing on the page fits what these steps point at, or several things do. The person sees these steps without a frame. If the thing does not come later, name it with selector, quote or both and send the request again: your newest request on a page takes the place of the one before.",
  withdrawn:
    "The person sees that the request is withdrawn. Answers they had begun stay theirs: they can still send them, and then they come with listen.",
} as const;

const placesNow = (steps: readonly Step[]): { step: string; target: WrittenPlace }[] => {
  const elsewhere = steps.findIndex(({ page }) => page !== undefined);
  return steps
    .slice(0, elsewhere === -1 ? steps.length : elsewhere)
    .flatMap(({ id, target }) => (target ? [{ step: id, target }] : []));
};

async function show(
  { request, page: wanted }: ShowRequest,
  session: SessionForCommand,
): Promise<Response> {
  const { url, canLookIn, isOpen } = pageFor(session, wanted);
  const page = withoutSecrets(url);
  await session.agent.request(page, request);
  const pointing = placesNow(request.steps);
  const targets = pointing.map(({ target }) => target);
  const found = canLookIn ? await thingsOf(targets, session) : [];
  const notFound = pointing.filter((_, index) => found[index] === null);
  const isNotLookedFor = isOpen && !canLookIn && pointing.length > 0;
  return done(
    {
      page,
      request: request.id,
      ...(notFound.length > 0 && { notFound }),
      note: [
        isOpen ? notes.asked : notes.notShownYet,
        ...(isNotLookedFor ? [hints.cannotLook] : []),
        ...(notFound.length > 0 ? [notes.missingSteps] : []),
      ].join(" "),
      ...session.toolNow(),
    },
    "listen",
  );
}

export const requestCommand: SliceCommand<ShowRequest> = {
  word: "request",
  most: 1,
  help: `  screen-feedback request <file or -> [--page <url>]
      Shows what you want from the person beside the page: what to look at, to try, to choose or to
      judge. It is a file of data without HTML and code, and takes the place of your request before.
      It has steps. A step can say something ("text"), point at something ("target"), show the page in a
      state ("sets", "page"), let values be tuned ("tunes") and ask ("questions"). Use only what the task
      needs; one step with one question is normal. Kinds of question: single-select,
      multi-select, number, text, and mark, where the person points at the page.
      "tunes" and "sets" use the names of "values", which you describe in the file. What was tuned
      comes back by itself, also without a question. When something has changed, "before" names the
      values that show the page as it was, and the person can switch.
      An option can set values while it is chosen ("sets"), and can need text or a mark ("needs").
      "suggestion" shows what you would answer and why. It is never chosen beforehand.
      Left out: "page" is the page that is open; "minItems" is 0 and "maxItems" is all; "send" is
      "together", at the end, while "at-once" sends each answer.
      The person can always comment on anything, answer in own words, skip, and ask you something, so
      do not ask for that. A question to you gets a reply like a comment: reply <request> done "...".
      Never ask for passwords or keys. When the person only looks and comments, open is enough.
      ${whereExamplesAre}
      All fields: ${schemas}/feedback-request.schema.json`,
  async parse([source], { page }, offered) {
    const from = required(source, `Say which file, or - for what you pipe in. ${whereExamplesAre}`);
    return {
      word: "request",
      request: readRequest(await readFrom(from), offered),
      ...(page && { page: urlOf(page) }),
    };
  },
  run: show,
};

export const withdrawCommand: SliceCommand<WithdrawRequest> = {
  word: "withdraw",
  most: 1,
  help: `  screen-feedback withdraw <request>
      Takes a request away when you no longer need the answers. The person sees that it is gone. What
      they sent stays, and what they had begun they can still send.`,
  parse([given]) {
    const request = required(given, "Say which request: withdraw <id of the request>.");
    if (!isIdOfRequest(request)) {
      throw new WrongRequest(`A request is called by its id, as in its file, not "${request}".`);
    }
    return { word: "withdraw", request };
  },
  async run({ request: key }, { agent, now, toolNow }) {
    const { tell } = await now();
    const request = tell.request(key) ? tell.idOf(key) : undefined;
    if (request === undefined) {
      return refusal(`There is no request ${key}. Nothing was changed.`, ["comments"]);
    }
    await agent.withdraw(request);
    return done({ withdrawn: key, note: notes.withdrawn, ...toolNow() }, ...nextOf(tell));
  },
};
