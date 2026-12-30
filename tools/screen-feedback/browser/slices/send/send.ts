import { cap, countBadge, make, say } from "@melodic-software/design-system";

import { newComment, newId } from "#core/annotation.ts";
import type { Comment, Reply } from "#core/generated/feedback-log.ts";
import { threadIdOf } from "#core/log.ts";
import { Refused } from "#core/refused.ts";
import { hasLostItsComment, whyNotSent } from "#core/sendable.ts";
import { withWords, wordsOf } from "#core/words.ts";

import type { PanelSlice, View } from "../../slice.ts";
import { word } from "../../strings.ts";
import { addressHere } from "../../surface/describe.ts";

type Item = Comment | Reply;

/** Sends all that can go. What cannot is named, and holds nothing up. */
export const send: PanelSlice = ({ session, drafts, explain, focusPanel }) => {
  let waiting: readonly { readonly item: Item; readonly reason: ReturnType<typeof whyNotSent> }[] =
    [];
  let pages: View["numberedComments"] = [];
  let lost: Item | undefined;
  const count = countBadge();
  const told = make("p", { class: "told", role: "status" });
  const key = cap({ words: word("send.all") }, () => void sendAll(), "small", "go");
  const row = make("div", { class: "send" }, told, count.node, key);
  const about = make("p", { class: "told", id: "lost-about" });
  const wayOut = make(
    "div",
    { class: "sure", role: "group", "aria-labelledby": about.id, hidden: true },
    about,
    make(
      "div",
      { class: "send" },
      cap({ words: word("lost.keep") }, () => void keepAsComment(), "small"),
      cap({ words: word("lost.delete") }, () => void drop(), "small"),
    ),
  );

  async function sendAll(): Promise<void> {
    try {
      await drafts.close();
      const stays = waiting.find(({ reason }) => reason === "too-long");
      await session.send(waiting.flatMap(({ item, reason }) => (reason ? [] : [item.id])));
      say(told, stays?.reason ? explain(new Refused(stays.reason, stays.item.id)) : "");
    } catch (error) {
      say(told, explain(error));
    }
  }
  async function keepAsComment(): Promise<void> {
    // Why: while its editor is open, the newest words are there.
    const [open, reply] = [drafts.now()?.item, lost];
    if (!reply || !(await drafts.close())) {
      return;
    }
    const thread = threadIdOf(reply);
    const source = pages.find(({ comment }) => comment === thread)?.page ?? addressHere();
    const start = newComment({ type: "SpecificResource", id: newId(), source });
    drafts.begin({ item: withWords(start, wordsOf(open?.id === reply.id ? open : reply)) });
    if (await drafts.areKept()) {
      await session.drop(reply.id);
    }
  }
  async function drop(): Promise<void> {
    if (lost && (await drafts.close())) {
      await session.drop(lost.id);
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
        say(about, lost ? word("lost.about", { words: wordsOf(lost) }) : "");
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
        row.hidden = length === 0;
      },
    },
  ];
};
