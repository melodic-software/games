import {
  button,
  type Drafts,
  make,
  type PartsScreen,
  quietButton,
  reasonOf,
  say,
  unitOf,
} from "@melodic-software/design-system";
import {
  type Lens,
  Looking,
  type Mark,
  PictureTable,
  type Shown,
} from "@melodic-software/image-comparison";

import { pictureAddress } from "./api-client.ts";
import { hasDraft } from "./drafts.ts";
import { judgeRow } from "./judge-row.ts";
import type { RoundToJudge } from "./messages.ts";
import { openPickKeys } from "./pick-keys.ts";
import { askedFor } from "./prompt-panel.ts";
import { openHonor } from "./round-honor.ts";
import { roundsRail } from "./rounds-rail.ts";
import { openKeeping } from "./save-picks.ts";
import { bestOf, isFinished, Judging, type Round } from "./session.ts";
import { verdictIcons, verdictWords, word } from "./strings.ts";
import { lookingTools } from "./view-controls.ts";
import { lettersOnTable } from "./visible-images.ts";

interface Given {
  readonly screen: PartsScreen;
  readonly drafts: Drafts;
  readonly rounds: readonly RoundToJudge[];
  readonly lensesFor: (kind: string) => Promise<readonly Lens[]>;
  readonly showNames: () => Promise<void>;
}

const sizesOfWords = [1.5, 1.25, 1.0625];
const hangsFrom = 1.5;

export function picking({ screen, drafts, rounds, lensesFor, showNames }: Given) {
  const keeping = openKeeping(drafts);
  const judging = new Judging(rounds, keeping.keep);
  for (const round of judging.rounds.filter((one) => hasDraft(drafts, one))) {
    keeping.keep(round);
  }
  const honor = openHonor(judging.rounds, showPictures);
  const troubleWords = make("p");
  const trouble = make(
    "div",
    { class: "pick-trouble", role: "alert", hidden: true },
    troubleWords,
    button({ words: word("trouble.again"), icon: "reset" }, reveal, "small"),
  );
  const told = make("p", { class: "notice told", role: "status", hidden: true });
  const tell = (words: string): void => {
    say(told, words);
    told.hidden = words === "";
  };

  function reveal(): void {
    trouble.hidden = true;
    keeping
      .sendAll()
      .then(showNames)
      .catch((error: unknown) => {
        say(troubleWords, word("trouble.notSaved", { reason: reasonOf(error) }));
        trouble.hidden = false;
      });
  }

  const looking = new Looking(screen);
  const table = new PictureTable({
    looking,
    choose: (letter) => judging.goLetter(letter),
    matched: () => tools.showMatching(),
  });
  const tools = lookingTools({
    table,
    looking,
    tell,
    counted: () => {
      honor.end();
      showPictures();
    },
  });
  const rail = roundsRail(judging);
  const asked = askedFor();
  const row = judgeRow(judging, reveal);
  let onTable: Round | undefined;
  let shown: Shown = { names: [], marks: new Map() };
  let wasNear = false;
  const stopLooking = looking.onChange(() => {
    if (table.isNear !== wasNear) {
      wasNear = table.isNear;
      fitWords();
    }
  });

  function showPictures(): void {
    const { round, picture } = judging;
    const { pictures } = round;
    const best = bestOf(round)?.letter;
    const marks = pictures.flatMap(({ letter, verdict }): [string, Mark][] =>
      verdict
        ? [
            [
              letter,
              {
                icon: verdictIcons[verdict],
                tone: verdictIcons[verdict],
                words: verdictWords[verdict],
              },
            ],
          ]
        : [],
    );
    const names = lettersOnTable({
      letters: pictures.map(({ letter }) => letter),
      chosen: picture?.letter,
      rival: judging.rival?.letter,
      best,
      count: tools.wanted,
      isHonoring: honor.isOn(),
    });
    tools.showCount(names.length);
    shown = {
      names,
      chosen: picture?.letter,
      largest: picture?.letter ?? best ?? pictures[0]?.letter,
      marks: new Map(marks),
    };
    fitWords();
    table.show(shown);
  }
  function fitWords(): void {
    const { clientWidth: width } = middle;
    const height = middle.clientHeight - hangsFrom * unitOf(middle);
    asked.whole.hidden = false;
    const needed = table.heightIn({ width, height }, shown);
    const isRoom = sizesOfWords.some((size) => {
      asked.whole.style.setProperty("--size", `${size}`);
      return asked.whole.offsetHeight <= height - needed;
    });
    asked.whole.hidden = !isRoom;
    middle.classList.toggle("has-words", isRoom);
    table.node.style.height = isRoom ? `${needed}px` : "";
    if (lookRow.hidden !== isRoom) {
      lookRow.hidden = isRoom;
      if (isRoom) {
        rail.node.after(tools.node);
      } else {
        lookRow.append(tools.node);
      }
    }
  }
  async function hang(round: Round): Promise<void> {
    onTable = round;
    asked.show(round);
    const lenses = await lensesFor(round.kind);
    if (onTable === round) {
      table.hang(
        round.name,
        round.pictures.map(({ letter, mark, shape }) => ({
          name: letter,
          address: pictureAddress(mark),
          width: shape,
          height: 1,
        })),
      );
      tools.meet(round.pictures.length, lenses);
      showPictures();
    }
  }
  function show(): void {
    const { round } = judging;
    rail.show();
    row.show();
    keeping.showFor(round);
    const isDecided = !judging.picture && isFinished(round) && bestOf(round) !== undefined;
    middle.classList.toggle("decided", isDecided);
    if (isDecided) {
      honor.begin(round);
    } else {
      honor.end();
    }
    if (onTable === round) {
      showPictures();
    } else {
      hang(round).catch((error: unknown) => {
        tell(word("trouble.notShown", { reason: reasonOf(error) }));
      });
    }
  }
  function toggleControls(): void {
    const isBare = page.classList.toggle("bare");
    back.hidden = !isBare;
    showPictures();
  }

  const pickKeys = openPickKeys({
    screen,
    judging,
    rowKeys: row.keys,
    toolKeys: tools.keys,
    matchingKeys: tools.matchingKeys,
    openAsked: asked.open,
    toggleControls,
    isOpen: () => page.isConnected,
  });
  const back = quietButton(
    { words: word("controls.show"), shortcut: "V", class: "back" },
    toggleControls,
  );
  back.hidden = true;
  const middle = make("div", { class: "middle" }, table.node, asked.whole, told, trouble, back);
  const seen = new ResizeObserver(fitWords);
  seen.observe(middle);
  const lookRow = make("div", { class: "look-row" }, asked.line, tools.node);
  const page = make(
    "main",
    { class: "pick takes-hands" },
    make(
      "header",
      { class: "top panel" },
      rail.node,
      make("div", { class: "how-far" }, rail.left, keeping.node),
      quietButton({ words: word("controls.keys"), shortcut: "?" }, pickKeys.openHelp),
      quietButton({ words: word("controls.hide"), shortcut: "V" }, toggleControls),
    ),
    lookRow,
    middle,
    make("footer", { class: "panel" }, row.node),
    pickKeys.helpNode,
    asked.sheet,
  );
  judging.onChange(show);
  queueMicrotask(show);
  return {
    node: page,
    dispose(): void {
      keeping.dispose();
      honor.end();
      stopLooking();
      pickKeys.dispose();
      seen.disconnect();
      table.dispose();
      tools.dispose();
    },
  };
}
