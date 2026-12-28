import { cap, icon, make, type PartsScreen, quietKey, say } from "@melodic-software/design-system";
import { languageNow } from "@melodic-software/localization";
import { digits, readShort } from "@melodic-software/tuning-values/value.ts";
import type { Changed, Settings, ValueBook } from "@melodic-software/tuning-values/value-store.ts";

import type { PanelPiece } from "../panel-types.ts";
import { word } from "../strings.ts";

interface Given {
  readonly book: ValueBook;
  readonly subject: string;
  readonly cameWith: Settings;
  readonly showMe?: (id: string) => void;
}
export interface ChangeList extends PanelPiece {
  warn(sentences: readonly string[]): void;
}

const listStyles = new URL("./changes.css", import.meta.url).href;
const knownRoles = new Map([
  ["owner", word("changes.byOwner")],
  ["friend", word("changes.byFriend")],
  ["agent", word("changes.byAgent")],
]);
const fewestPutBackTogether = 2;
const timeOf = (at: number): string =>
  new Date(at).toLocaleTimeString(languageNow(), {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

export function changeList(
  screen: PartsScreen,
  { book, subject, cameWith, showMe }: Given,
): ChangeList {
  screen.wear(listStyles);
  const cameCount = make("span", { class: "change-more" });
  const cameKey = quietKey({ words: word("changes.goBack") }, () =>
    book.load(subject, { name: word("changes.asItCame"), settings: cameWith }),
  );
  const came = make(
    "li",
    { class: "change change-came" },
    make("span", { class: "change-name" }, word("changes.asItCame")),
    cameCount,
    make("div", { class: "change-keys" }, cameKey),
  );
  const list = make("ul", { class: "changes" }, came);
  const none = make("p", { class: "change-none" }, word("changes.none"));
  const allWords = make("span");
  const all = quietKey({ words: "", icon: "undo" }, () =>
    book.resetMany(
      subject,
      book.changed(subject).map(({ id }) => id),
    ),
  );
  all.append(allWords);
  const warnings = make("div", { class: "change-warnings", role: "status" });
  const node = make("div", { class: "change-list" }, list, none, warnings, all);
  let shown = "";

  function lineOf({ id, from, to, by, at }: Changed): HTMLElement {
    const value = book.valueOf({ subject, id });
    const who = by === book.by ? word("changes.byYou") : (knownRoles.get(by) ?? by);
    const old =
      value.kind === "number" ? digits(value.step ?? 1, Number(from)) : readShort(value, from);
    return make(
      "li",
      { class: "change", "data-value": id },
      make("span", { class: "change-name" }, value.label),
      make(
        "span",
        { class: "change-numbers figures" },
        make("span", { class: "was" }, old),
        make("span", { "aria-label": word("changes.to") }, " → "),
        make("strong", {}, readShort(value, to)),
      ),
      make(
        "span",
        { class: "change-more" },
        at > 0 ? word("changes.whoAndWhen", { who, time: timeOf(at) }) : who,
      ),
      make(
        "div",
        { class: "change-keys" },
        showMe &&
          cap(
            {
              words: word("changes.show"),
              icon: "play",
              name: word("changes.showOne", { value: value.label }),
            },
            () => showMe(id),
            "small",
          ),
        quietKey(
          {
            words: word("changes.takeBack"),
            icon: "undo",
            name: word("changes.takeOneBack", { value: value.label }),
          },
          () => book.reset({ subject, id }),
        ),
      ),
    );
  }

  return {
    node,
    warn(sentences) {
      warnings.replaceChildren(
        ...sentences.map((words) => make("p", {}, icon("usable"), make("span", {}, words))),
      );
    },
    show() {
      const changes = book.changed(subject);
      const now = book.settingsOf(subject);
      const { values } = book.listOf(subject);
      const moved = Object.keys(values).filter((id) => values[id]?.start !== cameWith[id]).length;
      const isAsItCame = Object.keys(values).every((id) => now[id] === cameWith[id]);
      say(
        cameCount,
        isAsItCame
          ? word("changes.isAsItCame")
          : moved > 0
            ? word("changes.keptSince", { count: moved })
            : "",
      );
      cameKey.hidden = isAsItCame;
      none.hidden = changes.length > 0;
      all.hidden = changes.length < fewestPutBackTogether;
      say(
        allWords,
        changes.length === fewestPutBackTogether
          ? word("changes.bothBack")
          : word("changes.allBack", { count: changes.length }),
      );
      const words = JSON.stringify(changes);
      if (words !== shown) {
        shown = words;
        list.replaceChildren(came, ...changes.map(lineOf));
      }
    },
  };
}
