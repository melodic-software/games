import { lever, make, say } from "@melodic-software/design-system";

import { allFilesOf, type FileOfComment, type KindOfFiles, kindsOfFiles } from "#core/all-files.ts";
import { hasMark } from "#core/compose.ts";

import { keyToFile } from "../../file-view/key-to-file.ts";
import { quietKey } from "../../keys.ts";
import type { PanelSlice, View } from "../../slice.ts";
import { word } from "../../strings.ts";

const kinds = Object.keys(kindsOfFiles) as KindOfFiles[];

const styles = new URL("./files.css", import.meta.url).href;

const filesWindow: PanelSlice<"pass"> = ({
  screen,
  files: contents,
  openThread,
  session,
  viewFiles,
}) => {
  screen.wear(styles);
  let kind: KindOfFiles = "all";
  let last: View | undefined;
  let drawn = "";
  const which = lever({
    name: word("files.which"),
    options: kinds.map((value) => ({
      value,
      words: word(`files.${value}`),
      help: word(`files.${value}Help`),
    })),
    now: kind,
    look: "small",
    choose(next) {
      kind = next;
      show();
    },
  });
  const title = make("h2", {}, word("files.title"));
  const handle = make("div", { class: "name grip" }, title);
  const keys = make("div", { class: "keys" });
  const none = make("p", { class: "none" }, word("files.none"));
  const list = make("ul", { class: "all-files", "aria-label": word("files.title") });
  const node = make(
    "section",
    { class: "files-window", "aria-label": word("files.title") },
    make("header", {}, handle, keys),
    which.node,
    list,
    none,
  );

  function draw(
    { attachment, known }: FileOfComment,
    at: number,
    all: readonly FileOfComment[],
  ): HTMLElement {
    const { number, comment } = known;
    const [target] = comment.target;
    const name = word("files.open", { number });
    return make(
      "li",
      { class: "file" },
      keyToFile(contents.get(attachment, redraw), () =>
        viewFiles(
          all.map((one) => one.attachment),
          at,
        ),
      ),
      make(
        "button",
        {
          type: "button",
          class: "number",
          title: name,
          "aria-label": name,
          onclick: () => openThread(comment.id),
        },
        String(number),
      ),
      hasMark(comment)
        ? quietKey({ words: "", icon: "spot", name: word("thread.showPlace") }, () =>
            session.pass({ type: "go-to", target: target.id }),
          )
        : undefined,
    );
  }
  function redraw(): void {
    drawn = "";
    show();
  }
  function show(): void {
    const all = allFilesOf(last?.comments.values() ?? [], kind);
    const next = JSON.stringify(all.map(({ attachment, known }) => [attachment.id, known.number]));
    say(title, word("files.count", { count: all.length }));
    none.hidden = all.length > 0;
    if (next !== drawn) {
      drawn = next;
      list.replaceChildren(...all.map(draw));
    }
  }
  return {
    node,
    place: "window",
    name: "files",
    icon: "clip",
    title: word("files.title"),
    help: word("files.help"),
    atFirst: "open",
    share: 16,
    head: { handle, keys },
    show(view) {
      last = view;
      show();
    },
  };
};

export const files: PanelSlice<"pass"> = Object.assign(filesWindow, {
  settings: ["controls.files"] as const,
});
