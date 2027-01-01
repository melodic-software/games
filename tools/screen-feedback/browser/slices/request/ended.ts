import { make, say } from "@melodic-software/design-system";

import { contentOf } from "#core/edit.ts";
import type { Response } from "#core/generated/feedback-log.ts";
import { type RequestNow, requestOn, requestsOverOn } from "#core/request-now.ts";
import { whyNotSent } from "#core/sendable.ts";

import { decision } from "../../decision.ts";
import { cap } from "../../keys.ts";
import type { Desk, PanelPart, View } from "../../slice.ts";
import { word } from "../../strings.ts";
import { urlHere } from "../../surface/describe.ts";
import { type Line, linesOf } from "./in-words.ts";
import { lineList } from "./line-list.ts";

interface Ended {
  readonly now: RequestNow;
  readonly unsent: Response | undefined;
  readonly lines: readonly Line[];
}

export function endedRequests({
  session,
  drafts,
  explain,
  focusPanel,
  hasReplies,
}: Pick<Desk<"drop">, "session" | "drafts" | "explain" | "focusPanel" | "hasReplies">) {
  let view: View | undefined;
  let ended: Ended | undefined;
  let lastOpen: string | undefined;
  let isAside = false;
  const news = make("p", { class: "unseen", role: "status" });
  const answers = make("div", {});
  const send = cap(
    {
      words: word("request.sendAnswers"),
      help: word(hasReplies ? "request.sendAnswersHelp" : "request.forMakers"),
    },
    () => void act(sendAnswers),
    "small",
  );
  const drop = cap(
    { words: word("request.deleteAnswers"), help: word("request.deleteAnswersHelp") },
    () => void act((item) => session.drop({ item, basedOn: contentOf(item) })),
    "small",
  );
  const close = cap(
    { words: word("request.close"), help: word("request.closeHelp") },
    () => {
      lastOpen = undefined;
      redraw();
      focusPanel();
    },
    "small",
  );
  const { node, about, failed } = decision({
    id: "request-ended",
    more: answers,
    keys: [send, drop, close],
  });

  async function act(how: (unsent: Response) => Promise<void>): Promise<void> {
    if (!ended?.unsent) {
      return;
    }
    try {
      await how(ended.unsent);
      lastOpen = undefined;
      redraw();
      focusPanel();
    } catch (error) {
      say(failed, explain(error));
    }
  }
  function sendAnswers({ id, "sf:response": response }: Response): Promise<void> {
    const named = new Set(
      response.answers.flatMap((one) => ("comments" in one && one.comments) || []),
    );
    const isReady = (item: View["unsent"][number]): boolean =>
      view !== undefined && !whyNotSent(item, view.state, view.unsent);
    return drafts.sendAll(() => [
      id,
      ...(view?.unsent ?? [])
        .filter((one) => named.has(one.id) && isReady(one))
        .map((one) => one.id),
    ]);
  }

  function wordsAbout({ now }: Ended): string {
    const { title } = now.request["sf:request"];
    const withdrawn = hasReplies ? "request.withdrawn" : "request.withdrawnByMakers";
    return word(now.isWithdrawn ? withdrawn : "request.replaced", { title });
  }
  function endedIn({ state, unsentResponses, comments }: View): Ended | undefined {
    const all = requestsOverOn(state, urlHere()).map((now): Ended => {
      const { id, "sf:request": asked } = now.request;
      const response = unsentResponses.find(({ target }) => target[0] === id);
      const answers = response?.["sf:response"].answers ?? [];
      const lines = linesOf(asked, answers, (comment) => comments.get(comment)?.number).filter(
        ({ isAnswered }) => isAnswered,
      );
      return { now, lines, unsent: lines.length > 0 ? response : undefined };
    });
    return (
      all.findLast(({ unsent }) => unsent !== undefined) ??
      all.findLast(({ now }) => now.isWithdrawn && now.request.id === lastOpen)
    );
  }
  function redraw(): void {
    ended = view && endedIn(view);
    const { unsent, lines = [] } = ended ?? {};
    const what = ended ? wordsAbout(ended) : "";
    const said = unsent ? word("request.notSent", { what }) : what;
    say(about, said);
    say(news, isAside ? "" : said);
    node.hidden = !ended;
    for (const key of [send, drop]) {
      key.hidden = !unsent;
    }
    close.hidden = unsent !== undefined;
    answers.replaceChildren(lineList(lines));
    answers.hidden = lines.length === 0;
  }

  const nothing = (): void => undefined;
  const seats = {
    front: make("div", { class: "request-ended" }, news, node),
    aside: make("div", { class: "request-ended request-aside" }),
  };
  const front: PanelPart = { node: seats.front, place: "front", show: nothing };
  const aside: PanelPart = { node: seats.aside, place: "first", show: nothing };
  return {
    front,
    aside,
    waitingIn(next: View): string {
      const now = endedIn(next);
      return now?.unsent ? word("request.keptInDetails", { what: wordsAbout(now) }) : "";
    },
    show(next: View, isOtherAsked: boolean): void {
      view = next;
      lastOpen = requestOn(next.state, urlHere())?.request.id ?? lastOpen;
      if (isAside !== isOtherAsked) {
        isAside = isOtherAsked;
        seats[isAside ? "aside" : "front"].append(node);
      }
      redraw();
    },
    focus(): boolean {
      node.focus();
      return !node.hidden;
    },
  };
}
