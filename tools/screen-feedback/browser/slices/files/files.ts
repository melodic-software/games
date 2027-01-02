import { make, radioGroup, say } from "@melodic-software/design-system";

import { allFilesOf, type FileOfComment, type KindOfFiles, kindsOfFiles } from "#core/all-files.ts";
import type { Attachment } from "#core/files.ts";

import { keyToFile } from "../../file-view/key-to-file.ts";
import { quietButton } from "../../keys.ts";
import { openRows } from "../../rows.ts";
import type { PanelSlice, View } from "../../slice.ts";
import { word } from "../../strings.ts";
import { hasPlaceHere } from "../../surface/describe.ts";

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
  let timesLoaded = 0;
  let shown: readonly Attachment[] = [];
  const which = radioGroup({
    name: word("files.filter"),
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
  const rows = openRows(list);
  const node = make(
    "section",
    { class: "files-window", "aria-label": word("files.title") },
    make("header", {}, handle, keys),
    which.node,
    list,
    none,
  );

  function draw({ attachment, known }: FileOfComment): HTMLElement {
    const { number, comment } = known;
    const [target] = comment.target;
    const name = word("files.open", { number });
    return make(
      "li",
      { class: "file" },
      keyToFile(contents.get(attachment, redraw), () =>
        viewFiles(
          shown,
          shown.findIndex(({ id }) => id === attachment.id),
        ),
      ),
      make(
        "button",
        {
          type: "button",
          class: "badge number",
          title: name,
          "aria-label": name,
          onclick: () => openThread(comment.id),
        },
        make("span", {}, String(number)),
      ),
      hasPlaceHere(known)
        ? quietButton({ words: "", icon: "spot", name: word("thread.showPlace") }, () =>
            session.pass({ type: "go-to", target: target.id }),
          )
        : undefined,
    );
  }
  function redraw(): void {
    timesLoaded += 1;
    show();
  }
  function show(): void {
    const all = allFilesOf(last?.comments.values() ?? [], kind);
    shown = all.map(({ attachment }) => attachment);
    say(title, word("files.count", { count: all.length }));
    none.hidden = all.length > 0;
    rows.show(
      all.map((one) => ({
        key: one.attachment.id,
        content: [one.known.number, hasPlaceHere(one.known), timesLoaded],
        draw: () => draw(one),
      })),
    );
  }
  return {
    node,
    place: "window",
    name: "files",
    icon: "clip",
    title: word("files.title"),
    help: word("files.help"),
    letter: "F",
    atFirst: "open",
    size: 16,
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
