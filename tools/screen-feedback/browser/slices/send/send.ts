import { countBadge, make, say } from "@melodic-software/design-system";

import type { Comment, Reply } from "#core/generated/feedback-log.ts";
import { threadIdOf } from "#core/log.ts";
import { Refused } from "#core/refused.ts";
import { hasLostItsThread, whyNotSent } from "#core/sendable.ts";
import { textOf, withText } from "#core/text.ts";

import { asControl } from "../../controls.ts";
import { decision } from "../../decision.ts";
import { button, quietButton } from "../../keys.ts";
import type { PanelSlice, View } from "../../slice.ts";
import { word } from "../../strings.ts";
import { commentOnPage } from "../../surface/describe.ts";

type Item = Comment | Reply;

const styles = new URL("./send.css", import.meta.url).href;

const sendAllKey: PanelSlice = ({ screen, drafts, explain, focusPanel, openThread }) => {
  screen.wear(styles);
  let waiting: readonly { readonly item: Item; readonly reason: ReturnType<typeof whyNotSent> }[] =
    [];
  let pages: View["numberedComments"] = [];
  let lost: Item | undefined;
  let toSend: readonly string[] = [];
  const count = countBadge();
  const told = make("p", { class: "told", role: "status" });
  const key = asControl(
    "sendAll",
    button(
      { words: word("send.all"), help: word("send.allHelp") },
      () => void sendAll(),
      "small",
      "go",
    ),
  );
  const openNext = quietButton({ words: "", name: "", class: "open-drafts" }, () => {
    const { item } = drafts.now() ?? {};
    const next = toSend[toSend.indexOf(item ? threadIdOf(item) : "") + 1] ?? toSend[0];
    if (next !== undefined) {
      openThread(next);
    }
  });
  openNext.append(count.node);
  const row = make("div", { class: "send" }, told, openNext, key);
  const {
    node: wayOut,
    about,
    failed,
  } = decision({
    id: "lost-about",
    keys: [
      button(
        { words: word("lost.keep"), help: word("lost.keepHelp") },
        () => void keepAsComment(),
        "small",
      ),
      button(
        { words: word("lost.delete"), help: word("lost.deleteHelp") },
        () => void drop(),
        "small",
      ),
    ],
  });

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
    const start = commentOnPage(pages.find(({ comment }) => comment === thread)?.page);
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
  type Waiting = (typeof waiting)[number];
  const notOnItsWay = ({ item }: Waiting): boolean => !drafts.isBeingSent(item.id);
  return [
    {
      place: "context-menu",
      about: ["page"],
      section: "open",
      rowsOn: (_, { connection }) =>
        connection === "connected" && waiting.some((one) => !one.reason && notOnItsWay(one))
          ? [{ words: word("send.all"), help: word("send.allHelp"), choose: () => void sendAll() }]
          : [],
    },
    {
      node: wayOut,
      place: "body",
      show({ state, drafts: written, numberedComments }) {
        pages = numberedComments;
        waiting = written.map((item) => ({ item, reason: whyNotSent(item, state, written) }));
        const { item, reason } = waiting.find((one) => hasLostItsThread(one.reason)) ?? {};
        lost = item;
        const why = reason === "request-withdrawn" ? "lost.aboutRequest" : "lost.about";
        wayOut.hidden = lost === undefined;
        say(about, lost ? word(why, { words: textOf(lost) }) : "");
      },
    },
    {
      node: row,
      place: "footer",
      show() {
        const isToSend = ({ reason }: Waiting): boolean =>
          reason === undefined || reason === "too-long";
        const all = waiting.filter((one) => isToSend(one) && notOnItsWay(one));
        const { length } = all;
        toSend = [...new Set(all.map(({ item }) => threadIdOf(item)))];
        count.show(length);
        openNext.ariaLabel = word("delivery.drafts", { count: length });
        openNext.title = openNext.ariaLabel;
        openNext.disabled = length === 0;
        key.disabled = length === 0;
        key.title = word(length === 0 ? "send.allNone" : "send.allHelp");
      },
    },
  ];
};

export const send: PanelSlice = Object.assign(sendAllKey, {
  settings: ["controls.sendAll"] as const,
});
