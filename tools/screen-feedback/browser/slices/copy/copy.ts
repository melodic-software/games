import { type Anchor, make, type OwnIcon, say } from "@melodic-software/design-system";
import { strToU8, zipSync } from "fflate";

import { hasBody, timeNow } from "#core/annotation.ts";
import {
  filesIn,
  folderOfFile,
  nameOfFiles,
  nameOfLog,
  portableName,
  textOfLog,
  withDrafts,
} from "#core/copy-of-log.ts";
import { attachmentsOf } from "#core/files.ts";
import type { LogEvent } from "#core/generated/feedback-log.ts";
import { Refused } from "#core/refused.ts";

import { quietButton } from "../../keys.ts";
import type { PanelSlice, View } from "../../slice.ts";
import { word } from "../../strings.ts";
import { commentsAsText } from "./as-text.ts";

const saving: OwnIcon = {
  name: "save",
  lines: "M8 2.75v7.500M4.8 7.25 8 10.45 11.2 7.25M3 13.25h10",
};
const sheets: OwnIcon = { name: "copy", lines: "M5.500 5.500h7.500v8H5.500zM3 10.500v-8h7.500" };
const patienceMilliseconds = 60_000;

const namesIn = (events: readonly LogEvent[]): ReadonlyMap<string, string> =>
  new Map(
    events
      .flatMap((event) => (event.type === "sent" ? event.batch.first.items : []))
      .filter(hasBody)
      .flatMap(attachmentsOf)
      .map(({ id, label = "" }) => [id, label]),
  );

function download(content: Uint8Array<ArrayBuffer>, name: string): void {
  const address = URL.createObjectURL(new Blob([content], { type: "application/zip" }));
  make("a", { href: address, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(address), patienceMilliseconds);
}

export const copy: PanelSlice<never> = ({ drafts, files, explain, tellDone }) => {
  let last: View | undefined;
  const told = make("p", { class: "told", role: "status" });

  async function contentsOf(events: readonly LogEvent[]) {
    const names = namesIn(events);
    const found = [...filesIn(events)].map(async (id) => {
      const label = names.get(id) ?? "picture.png";
      const content = await files
        .whole({ type: "Dataset", id, format: "", label })
        .then((file) => file?.arrayBuffer())
        .catch(() => undefined);
      const path = `${nameOfFiles}/${folderOfFile(id)}/${portableName(label)}`;
      return { label, path, bytes: content && new Uint8Array(content) };
    });
    return Promise.all(found);
  }
  async function save(): Promise<void> {
    await drafts.areKept();
    if (!last) {
      return;
    }
    const at = timeNow();
    const { events, state, drafts: written, unsaved } = last;
    const items = new Map(
      [...written, ...unsaved.map(({ item }) => item)].map((one) => [one.id, one]),
    );
    const all = withDrafts(events, { items: [...items.values()], state, at });
    const contents = await contentsOf(all.events);
    const stored = contents.flatMap(({ path, bytes }) =>
      bytes ? [[path, [bytes, { level: 0 }]] as const] : [],
    );
    download(
      zipSync({ [nameOfLog]: strToU8(textOfLog(all.events)), ...Object.fromEntries(stored) }),
      `${word("copy.name")}-${at.slice(0, 10)}.zip`,
    );
    const lost = contents.filter(({ bytes }) => !bytes).map(({ label }) => label);
    say(
      told,
      [
        ...(lost.length > 0 ? [word("copy.without", { names: lost.join(", ") })] : []),
        ...[...all.whyNot].map(([id, reason]) => explain(new Refused(reason, id))),
      ].join(" "),
    );
  }
  async function copyText(): Promise<void> {
    await drafts.areKept();
    try {
      await navigator.clipboard.writeText(commentsAsText([...(last?.comments.values() ?? [])]));
      say(told, word("copy.copied"));
    } catch {
      say(told, word("copy.notCopied"));
    }
  }
  async function copyOne(id: string, anchor: Anchor): Promise<void> {
    await drafts.areKept(id);
    const known = last?.comments.get(id);
    if (!known) {
      return;
    }
    try {
      await navigator.clipboard.writeText(commentsAsText([known]));
      tellDone(word("copy.copied"), anchor);
    } catch {
      tellDone(word("copy.oneNotCopied"), anchor);
    }
  }
  let opened = "";
  const openedKey = quietButton(
    { words: "", icon: sheets, name: word("copy.text"), help: word("copy.oneHelp") },
    () => void copyOne(opened, openedKey),
  );
  const run = (act: () => Promise<void>) => (): void => {
    say(told, "");
    act().catch((error: unknown) => say(told, explain(error)));
  };
  const keys = [
    quietButton(
      { words: word("copy.export"), icon: saving, help: word("copy.exportHelp") },
      run(save),
    ),
    quietButton(
      { words: word("copy.text"), icon: sheets, help: word("copy.textHelp") },
      run(copyText),
    ),
  ];
  return [
    {
      node: make("div", { class: "extras copy" }, ...keys, told),
      place: "body",
      show(view) {
        last = view;
        for (const key of keys) {
          key.disabled = view.comments.size === 0;
        }
      },
    },
    {
      node: openedKey,
      place: "conversation",
      show(comment, view) {
        last = view;
        opened = comment;
        openedKey.disabled = !view.comments.has(comment);
      },
    },
    {
      place: "context-menu",
      about: ["mark", "comment"],
      section: "change",
      actionsOn(id, { comments }, anchor) {
        return comments.has(id)
          ? [
              {
                words: word("copy.text"),
                help: word("copy.oneHelp"),
                choose: () => void copyOne(id, anchor),
              },
            ]
          : [];
      },
    },
  ];
};
