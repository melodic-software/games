import {
  cap,
  make,
  type PartsScreen,
  quietKey,
  say,
  setLatched,
} from "@melodic-software/design-system";
import { Looking, PictureTable } from "@melodic-software/image-comparison";

import { pageKey } from "../../core/marks.ts";
import {
  isPage,
  type PlannedOption,
  type PlannedQuestion,
  type PlannedShow,
} from "../../core/plan.ts";
import { word } from "../strings.ts";
import { type Hanging, hangingOf, isToday, mostSeen } from "./image-layout.ts";
import { openPlayer } from "./media-player.ts";
import { openPageView } from "./page-view.ts";
import { closerTo, copiesOf, percentOf, shareOf } from "./piece.ts";

export interface Clicked {
  readonly show: PlannedShow;
  /** Right and down, in percent of the file. */
  readonly point: [number, number];
  readonly seconds?: number;
}
interface Given {
  readonly screen: PartsScreen;
  readonly play: () => void;
  readonly clicked: (spot: Clicked) => void;
  readonly moved: () => void;
  readonly enlarge: (show: PlannedShow) => void;
}
export type Wall = ReturnType<typeof openWall>;

const high = 1000;

const isPicture = ({ kind }: PlannedShow): boolean => kind === "picture";
const isPlayed = (show: PlannedShow): boolean => !(isPicture(show) || isPage(show));
const only = (
  show: PlannedShow | undefined,
  isWanted: (show: PlannedShow) => boolean,
): PlannedShow | undefined => (show && isWanted(show) ? show : undefined);

/** Up to three large pictures of one option. All are looked at in the same place at once. */
export function openWall({ screen, play, clicked, moved, enlarge }: Given) {
  let hung: Hanging = [];
  let question: PlannedQuestion | undefined;
  let isTodayHeld = false;
  const looking = new Looking(screen);
  const places = Array.from({ length: mostSeen }, (_, place) => {
    const table = new PictureTable({
      looking,
      isBare: true,
      matched: () => undefined,
      choose(name, { x, y }) {
        const show = hung[place]?.find((one) => one.name === name);
        if (show) {
          clicked({ show, point: percentOf([x, y], show.piece) });
        }
      },
    });
    const player = openPlayer({
      clicked: ({ show, at, seconds }) =>
        clicked({ show, point: percentOf(at, show.piece), seconds }),
    });
    const page = openPageView(enlarge);
    const name = make("b", { class: "picture-name" });
    const under = make("div", { class: "under-picture takes-hands" }, name, page.key);
    const cell = make(
      "div",
      { class: `cell cell-${place + 1}` },
      table.node,
      player.node,
      page.node,
      under,
    );
    cell.addEventListener("dblclick", (event) => event.stopPropagation(), { capture: true });
    return { table, player, page, name, under, cell };
  });
  const cells = places.map(({ cell }) => cell);

  const todayKey = quietKey(
    { words: word("option.holdToday"), shortcut: pageKey.today },
    () => undefined,
  );
  todayKey.addEventListener("pointerdown", (event) => {
    todayKey.setPointerCapture(event.pointerId);
    showToday(true);
  });
  for (const end of ["pointerup", "pointercancel"]) {
    todayKey.addEventListener(end, () => showToday(false));
  }
  const playKey = cap({ words: word("option.play"), shortcut: pageKey.play, icon: "play" }, play);
  const pictureKeys = make("div", { class: "picture-keys" }, playKey, todayKey);

  function showToday(isHeld: boolean): void {
    if (isTodayHeld !== isHeld) {
      isTodayHeld = isHeld;
      setLatched(todayKey, isHeld);
      lay();
    }
  }
  function showAt(place: number): PlannedShow | undefined {
    const [own, today] = hung[place] ?? [];
    return isTodayHeld && today ? today : own;
  }
  function lay(): void {
    places.forEach(({ table, player, page, name }, place) => {
      const show = showAt(place);
      const picture = only(show, isPicture);
      table.node.hidden = !picture;
      if (picture) {
        table.show({ names: [picture.name], marks: new Map() });
      }
      player.show(only(show, isPlayed));
      page.show(only(show, isPage));
      say(name, show?.name ?? "");
    });
    moved();
  }
  function hangPictures(set: string): void {
    const first = hung.findIndex((shows) => shows.some(isPage));
    places.forEach(({ table, page }, place) => {
      page.hang((hung[place] ?? []).filter(isPage), place === first);
      const shows = (hung[place] ?? []).filter(isPicture);
      table.hang(
        set,
        shows.map((show) => ({
          name: show.name,
          address: show.address,
          width: high * show.shape,
          height: high,
          copies: copiesOf(show),
        })),
      );
    });
    lay();
  }
  function putKeys(option: PlannedOption): void {
    const live = hung.findIndex((shows) => shows[0]?.isLive);
    const swapped = hung.findIndex((shows) => shows.length > 1);
    places[Math.max(0, live, swapped)]?.under.append(pictureKeys);
    playKey.hidden = !option.canBePlayed;
    todayKey.hidden = swapped < 0;
  }

  const stopLooking = looking.onChange(moved);
  const watch = new ResizeObserver(moved);
  for (const cell of cells) {
    watch.observe(cell);
  }
  return {
    cells,
    dispose(): void {
      stopLooking();
      watch.disconnect();
      for (const { table, player } of places) {
        table.dispose();
        player.dispose();
      }
    },
    show(next: PlannedQuestion, option: PlannedOption, moment: string | undefined): void {
      const kept = question?.id === next.id && !looking.isWhole ? looking.goal : undefined;
      question = next;
      hung = hangingOf(next, option, moment);
      isTodayHeld = false;
      cells.forEach((cell, place) => {
        cell.hidden = place >= hung.length;
        const [first] = hung[place] ?? [];
        cell.toggleAttribute("data-compared", first !== undefined && isToday(first));
      });
      putKeys(option);
      hangPictures(`${next.id}/${option.id}/${moment}`);
      if (kept) {
        looking.put(kept);
      }
    },
    get hasToday(): boolean {
      return hung.some((shows) => shows.length > 1);
    },
    showToday,
    markNext(isToPlay: boolean): void {
      playKey.classList.toggle("go", isToPlay);
    },
    get hasPictures(): boolean {
      return hung.some((shows) => shows.some(isPicture));
    },
    get hasPages(): boolean {
      return hung.some((shows) => shows.some(isPage));
    },
    enlarge: (): void => places.find(({ page }) => page.isShown)?.page.enlarge(),
    toggleCloser(): void {
      const shown = hung.flat().find(isPicture);
      if (looking.isWhole && shown) {
        looking.moveTo(closerTo(question?.closeUp, shown.piece));
      } else {
        looking.showWhole();
      }
    },
    silence(): void {
      for (const { player, page } of places) {
        player.silence();
        page.hang([], false);
      }
    },
    goTo(file: string, seconds: number): void {
      for (const { player } of places) {
        player.goTo(file, seconds);
      }
    },
    showOf: (file: string): PlannedShow | undefined => hung.flat().find((one) => one.file === file),
    placeOf(file: string, point: readonly number[]) {
      for (const [index, { table, player }] of places.entries()) {
        const show = hung[index]?.find((one) => one.file === file);
        if (show) {
          const [x, y] = shareOf(point, show.piece);
          return isPicture(show) ? table.placeOf(show.name, { x, y }) : player.placeOf(file, point);
        }
      }
      return undefined;
    },
  };
}
