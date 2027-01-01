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
import { linesOf } from "./in-words.ts";
import { lineList } from "./line-list.ts";

interface Ended {
  readonly now: RequestNow;
  readonly unsent: Response | undefined;
}

export function endedRequests({
  session,
  drafts,
  explain,
  focusPanel,
}: Pick<Desk<"drop">, "session" | "drafts" | "explain" | "focusPanel">) {
  let view: View | undefined;
  let ended: Ended | undefined;
  let lastOpen: string | undefined;
  const news = make("p", { class: "unseen", role: "status" });
  const answers = make("div", {});
  const send = cap(
    { words: word("request.sendAnswers"), help: word("request.sendAnswersHelp") },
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

  function endedIn({ state, unsentResponses }: View): Ended | undefined {
    const all = requestsOverOn(state, urlHere()).map((now) => ({
      now,
      unsent: unsentResponses.find(({ target }) => target[0] === now.request.id),
    }));
    return (
      all.findLast(({ unsent }) => unsent !== undefined) ??
      all.findLast(({ now }) => now.isWithdrawn && now.request.id === lastOpen)
    );
  }
  function wordsAbout({ now, unsent }: Ended): string {
    const { title } = now.request["sf:request"];
    const what = word(now.isWithdrawn ? "request.withdrawn" : "request.replaced", { title });
    return unsent ? word("request.notSent", { what }) : what;
  }
  function redraw(): void {
    ended = view && endedIn(view);
    const { now, unsent } = ended ?? {};
    const said = ended ? wordsAbout(ended) : "";
    say(about, said);
    say(news, said);
    node.hidden = !ended;
    for (const key of [send, drop]) {
      key.hidden = !unsent;
    }
    close.hidden = unsent !== undefined;
    const lines =
      now && unsent
        ? linesOf(
            now.request["sf:request"],
            unsent["sf:response"].answers,
            (id) => view?.comments.get(id)?.number,
          )
        : [];
    answers.replaceChildren(lineList(lines.filter(({ isAnswered }) => isAnswered)));
    answers.hidden = lines.length === 0;
  }

  const part: PanelPart = {
    node: make("div", { class: "request-ended" }, news, node),
    place: "front",
    show(next) {
      view = next;
      lastOpen = requestOn(next.state, urlHere())?.request.id ?? lastOpen;
      redraw();
    },
  };
  return {
    part,
    focus(): boolean {
      node.focus();
      return !node.hidden;
    },
  };
}
