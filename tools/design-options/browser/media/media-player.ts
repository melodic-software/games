import { cap, clamp, icon, isStill, make, say, setLatched } from "@melodic-software/design-system";

import type { PlannedShow } from "../../core/plan.ts";
import { word } from "../strings.ts";
import { type Point, shareOf } from "./piece.ts";
import { drawPeaks, peaksOf } from "./waveform.ts";

interface Heard {
  readonly show: PlannedShow;
  readonly at: Point;
  readonly seconds: number;
}
interface Given {
  readonly clicked: (heard: Heard) => void;
}

const middle = 0.5;
const inTenths = (seconds: number): number => Math.round(seconds * 10) / 10;

export function timeOf(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function boxOf(screen: HTMLElement, media: HTMLMediaElement | undefined): DOMRect {
  const box = screen.getBoundingClientRect();
  if (!(media instanceof HTMLVideoElement) || !media.videoWidth) {
    return box;
  }
  const scale = Math.min(box.width / media.videoWidth, box.height / media.videoHeight);
  const [wide, high] = [media.videoWidth * scale, media.videoHeight * scale];
  return new DOMRect(
    box.left + (box.width - wide) / 2,
    box.top + (box.height - high) / 2,
    wide,
    high,
  );
}

/** A film or a sound in the place of a picture. A click in it says something about that moment. */
export function openPlayer({ clicked }: Given) {
  const screen = make("div", { class: "player-screen" });
  const playKey = make("button", { type: "button", class: "cap square", onclick: turn });
  const run = make("input", {
    type: "range",
    class: "player-run",
    min: 0,
    max: 1,
    step: "any",
    "aria-label": word("player.place"),
  });
  const time = make("span", { class: "player-time figures" });
  const soundKey = cap({ words: word("player.sound") }, hush, "small", "latch");
  const node = make(
    "figure",
    { class: "player", hidden: true },
    screen,
    make("div", { class: "player-bar" }, playKey, run, time, soundKey),
  );
  let show: PlannedShow | undefined;
  let media: HTMLMediaElement | undefined;
  let waveSize: ResizeObserver | undefined;
  let openings = 0;

  // Why: peaks resolve asynchronously, so bumping openings ignores stale loads after reopen/dispose.
  function forgetWave(): void {
    openings += 1;
    waveSize?.disconnect();
    waveSize = undefined;
  }

  const lengthNow = (): number => (media && Number.isFinite(media.duration) ? media.duration : 0);
  function start(): void {
    media?.play().catch(() => undefined);
  }
  function turn(): void {
    if (media?.paused) {
      start();
    } else {
      media?.pause();
    }
  }
  function hush(): void {
    if (media) {
      media.muted = !media.muted;
      setLatched(soundKey, !media.muted);
    }
  }
  function tick(): void {
    if (!media) {
      return;
    }
    const { currentTime, paused } = media;
    const length = lengthNow();
    run.value = String(length ? currentTime / length : 0);
    node.style.setProperty("--done", run.value);
    say(time, word("player.time", { now: timeOf(currentTime), length: timeOf(length) }));
    const face = word(paused ? "player.play" : "player.pause");
    if (playKey.title !== face) {
      playKey.title = face;
      playKey.setAttribute("aria-label", face);
      playKey.replaceChildren(icon(paused ? "play" : "still"));
    }
  }
  run.addEventListener("input", () => {
    if (media && lengthNow() > 0) {
      media.currentTime = Number(run.value) * lengthNow();
    }
  });
  screen.addEventListener("click", ({ clientX, clientY }) => {
    if (!show || !media) {
      return;
    }
    const box = boxOf(screen, media);
    const across = clamp((clientX - box.left) / box.width, 0, 1);
    const down = clamp((clientY - box.top) / box.height, 0, 1);
    const isSound = show.kind === "sound";
    media.pause();
    if (isSound) {
      media.currentTime = across * lengthNow();
    }
    const seconds = inTenths(isSound ? across * lengthNow() : media.currentTime);
    clicked({ show, at: [across, isSound ? middle : down], seconds });
  });

  function hangSound(sound: HTMLMediaElement, address: string): void {
    const canvas = make("canvas", { class: "player-wave" });
    screen.replaceChildren(canvas, make("span", { class: "player-needle" }), sound);
    const opening = openings;
    peaksOf(address)
      .then((peaks) => {
        if (opening === openings) {
          waveSize = new ResizeObserver(() => drawPeaks(canvas, peaks));
          waveSize.observe(canvas);
        }
      })
      .catch(() => undefined);
  }
  function open({ kind, address, hasSound }: PlannedShow): void {
    const isSound = kind === "sound";
    media = make(isSound ? "audio" : "video", {
      src: address,
      loop: true,
      preload: "auto",
      playsinline: true,
    });
    media.muted = !isSound;
    for (const event of ["timeupdate", "play", "pause", "loadedmetadata"]) {
      media.addEventListener(event, tick);
    }
    if (isSound) {
      hangSound(media, address);
    } else {
      screen.replaceChildren(media);
      if (!isStill(node)) {
        start();
      }
    }
    soundKey.hidden = isSound || !hasSound;
    setLatched(soundKey, false);
    tick();
  }

  return {
    node,
    show(next: PlannedShow | undefined): void {
      node.hidden = next === undefined;
      if (next?.address === show?.address) {
        return;
      }
      forgetWave();
      media?.pause();
      media = undefined;
      show = next;
      if (next) {
        open(next);
      }
    },
    silence: () => media?.pause(),
    dispose(): void {
      forgetWave();
      media?.pause();
    },
    goTo(file: string, seconds: number): void {
      if (media && show?.file === file) {
        media.pause();
        media.currentTime = seconds;
      }
    },
    placeOf(file: string, point: readonly number[]) {
      if (!show || node.hidden || show.file !== file) {
        return undefined;
      }
      const box = boxOf(screen, media);
      const [right, down] = shareOf(point, show.piece);
      return { x: box.left + right * box.width, y: box.top + down * box.height };
    },
  };
}
