import { make, say } from "@melodic-software/design-system";

import { contentOf } from "#core/edit.ts";
import type { Response } from "#core/generated/feedback-log.ts";
import { type RequestNow, requestsOpenOn, requestsOverOn } from "#core/request-now.ts";
import { whyNotSent } from "#core/sendable.ts";

import { decision } from "../../decision.ts";
import { button } from "../../keys.ts";
import type { Desk, PanelPart, View } from "../../slice.ts";
import { word } from "../../strings.ts";
import { urlHere } from "../../surface/describe.ts";
import { type Line, linesOf } from "./in-words.ts";
import { lineList } from "./line-list.ts";

interface Ended {
  readonly now: RequestNow;
  readonly draft: Response | undefined;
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
  const wasOpen = new Set<string>();
  let isAside = false;
  const news = make("p", { class: "unseen", role: "status" });
  const answers = make("div", {});
  const send = button(
    {
      words: word("request.sendAnswers"),
      help: word(hasReplies ? "request.sendAnswersHelp" : "request.forMakers"),
    },
    () => void act(sendAnswers),
    "small",
  );
  const drop = button(
    { words: word("request.deleteAnswers"), help: word("request.deleteAnswersHelp") },
    () => void act((item) => session.drop({ item, basedOn: contentOf(item) })),
    "small",
  );
  const close = button(
    { words: word("request.close"), help: word("request.closeHelp") },
    dismiss,
    "small",
  );
  const { node, about, failed } = decision({
    id: "request-ended",
    more: answers,
    keys: [send, drop, close],
  });

  function dismiss(): void {
    wasOpen.clear();
    redraw();
    focusPanel();
  }
  async function act(how: (draft: Response) => Promise<void>): Promise<void> {
    if (!ended?.draft) {
      return;
    }
    try {
      await how(ended.draft);
      dismiss();
    } catch (error) {
      say(failed, explain(error));
    }
  }
  function sendAnswers({ id, "sf:response": response }: Response): Promise<void> {
    const named = new Set(
      response.answers.flatMap((one) => ("comments" in one && one.comments) || []),
    );
    const isReady = (item: View["drafts"][number]): boolean =>
      view !== undefined && !whyNotSent(item, view.state, view.drafts);
    return drafts.sendAll(() => [
      id,
      ...(view?.drafts ?? [])
        .filter((one) => named.has(one.id) && isReady(one))
        .map((one) => one.id),
    ]);
  }

  function wordsAbout({ now }: Ended): string {
    const { title } = now.request["sf:request"];
    const withdrawn = hasReplies ? "request.withdrawn" : "request.withdrawnByMakers";
    return word(now.isWithdrawn ? withdrawn : "request.replaced", { title });
  }
  function endedIn({ state, draftResponses, comments }: View): Ended | undefined {
    const all = requestsOverOn(state, urlHere()).map((now): Ended => {
      const { id, "sf:request": asked } = now.request;
      const response = draftResponses.find(({ target }) => target[0] === id);
      const answers = response?.["sf:response"].answers ?? [];
      const lines = linesOf(asked, answers, (comment) => comments.get(comment)?.number).filter(
        ({ isAnswered }) => isAnswered,
      );
      return { now, lines, draft: lines.length > 0 ? response : undefined };
    });
    const asking = requestsOpenOn(state, urlHere()).map(({ agent }) => agent);
    return (
      all.findLast(({ draft }) => draft !== undefined) ??
      all.findLast(
        ({ now: { isWithdrawn, request, agent } }) =>
          isWithdrawn && wasOpen.has(request.id) && !asking.includes(agent),
      )
    );
  }
  function redraw(): void {
    ended = view && endedIn(view);
    const { draft, lines = [] } = ended ?? {};
    const what = ended ? wordsAbout(ended) : "";
    const said = draft ? word("request.notSent", { what }) : what;
    say(about, said);
    say(news, isAside ? "" : said);
    node.hidden = !ended;
    for (const key of [send, drop]) {
      key.hidden = !draft;
    }
    close.hidden = draft !== undefined;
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
      return now?.draft ? word("request.keptInDetails", { what: wordsAbout(now) }) : "";
    },
    show(next: View, isOtherAsked: boolean): void {
      view = next;
      for (const { request } of requestsOpenOn(next.state, urlHere())) {
        wasOpen.add(request.id);
      }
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
