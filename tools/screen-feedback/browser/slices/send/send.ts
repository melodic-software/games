import { countBadge, make, say } from "@melodic-software/design-system";

import { newComment, newIdAlsoOnPlainHttp } from "#core/annotation.ts";
import type { Comment, Reply } from "#core/generated/feedback-log.ts";
import { threadIdOf } from "#core/log.ts";
import { Refused } from "#core/refused.ts";
import { hasLostItsComment, whyNotSent } from "#core/sendable.ts";
import { textOf, withText } from "#core/text.ts";

import { asControl } from "../../controls.ts";
import { cap } from "../../keys.ts";
import type { PanelSlice, View } from "../../slice.ts";
import { word } from "../../strings.ts";
import { urlHere } from "../../surface/describe.ts";

type Item = Comment | Reply;

const styles = new URL("./send.css", import.meta.url).href;

const sendAllKey: PanelSlice = ({ screen, drafts, explain, focusPanel }) => {
  screen.wear(styles);
  let waiting: readonly { readonly item: Item; readonly reason: ReturnType<typeof whyNotSent> }[] =
    [];
  let pages: View["numberedComments"] = [];
  let lost: Item | undefined;
  const count = countBadge();
  const told = make("p", { class: "told", role: "status" });
  const key = asControl(
    "sendAll",
    cap(
      { words: word("send.all"), help: word("send.allHelp") },
      () => void sendAll(),
      "small",
      "go",
    ),
  );
  const roomForCount = asControl("sendAll", make("span", { class: "room-for-count" }, count.node));
  const row = make("div", { class: "send" }, told, roomForCount, key);
  const about = make("p", { class: "told", id: "lost-about" });
  const failed = make("p", { class: "told", role: "status" });
  const wayOut = make(
    "div",
    { class: "sure", role: "group", "aria-labelledby": about.id, hidden: true },
    about,
    failed,
    make(
      "div",
      { class: "send" },
      cap(
        { words: word("lost.keep"), help: word("lost.keepHelp") },
        () => void keepAsComment(),
        "small",
      ),
      cap(
        { words: word("lost.delete"), help: word("lost.deleteHelp") },
        () => void drop(),
        "small",
      ),
    ),
  );

  async function sendAll(): Promise<void> {
    const isByKey = key.matches(":focus-visible");
    try {
      await drafts.sendAll(() => waiting.flatMap(({ item, reason }) => (reason ? [] : [item.id])));
      const stays = waiting.find(({ reason }) => reason === "too-long");
      say(told, stays?.reason ? explain(new Refused(stays.reason, stays.item.id)) : "");
      if (isByKey && key.disabled && !hasFocus()) {
        focusPanel();
      }
    } catch (error) {
      say(told, explain(error));
    }
  }
  function hasFocus(): boolean {
    const { activeElement } = row.getRootNode() as ShadowRoot;
    return activeElement !== null && activeElement !== key;
  }
  async function keepAsComment(): Promise<void> {
    const [open, reply] = [drafts.now()?.item, lost];
    if (!reply) {
      return;
    }
    const thread = threadIdOf(reply);
    const source = pages.find(({ comment }) => comment === thread)?.page ?? urlHere();
    const start = newComment({ type: "SpecificResource", id: newIdAlsoOnPlainHttp(), source });
    const item = withText(start, textOf(open?.id === reply.id ? open : reply));
    drafts.begin({ item });
    if (await drafts.areKept(item.id)) {
      await discard(reply);
    } else {
      await discard(item);
      say(failed, word("send.failed"));
    }
  }
  async function discard({ id }: Item): Promise<void> {
    try {
      await drafts.discard(id);
      say(failed, "");
    } catch (error) {
      say(failed, explain(error));
    }
  }
  async function drop(): Promise<void> {
    if (lost) {
      await discard(lost);
      focusPanel();
    }
  }
  return [
    {
      node: wayOut,
      place: "body",
      show({ state, unsent, numberedComments }) {
        pages = numberedComments;
        waiting = unsent.map((item) => ({ item, reason: whyNotSent(item, state, unsent) }));
        lost = waiting.find(({ reason }) => hasLostItsComment(reason))?.item;
        wayOut.hidden = lost === undefined;
        say(about, lost ? word("lost.about", { words: textOf(lost) }) : "");
      },
    },
    {
      node: row,
      place: "footer",
      show() {
        const isToSend = ({ reason }: (typeof waiting)[number]): boolean =>
          reason === undefined || reason === "too-long";
        const { length } = waiting.filter(isToSend);
        count.show(length);
        key.disabled = length === 0;
      },
    },
  ];
};

export const send: PanelSlice = Object.assign(sendAllKey, {
  settings: ["controls.sendAll"] as const,
});
