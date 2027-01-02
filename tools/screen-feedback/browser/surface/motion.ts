import { rootsIn } from "./private.ts";

type GoOn = () => void;

const isEndless = (motion: Animation): boolean =>
  motion.effect?.getComputedTiming().endTime === Number.POSITIVE_INFINITY;
const movesByItself = ({ playState, playbackRate, timeline }: Animation): boolean =>
  playState === "running" && playbackRate !== 0 && timeline instanceof DocumentTimeline;

const isDrawingMoving = (drawing: SVGSVGElement): boolean => !drawing.animationsPaused();
const everywhere = <Thing extends Element>(selector: string): Thing[] =>
  rootsIn().flatMap((root) => [...root.querySelectorAll<Thing>(selector)]);

function holdAnimation(motion: Animation): GoOn {
  const { playbackRate } = motion;
  motion.playbackRate = 0;
  return () => {
    if (motion.playbackRate === 0) {
      motion.playbackRate = playbackRate;
    }
  };
}
function holdVideo(video: HTMLVideoElement): GoOn {
  video.pause();
  return () => {
    if (video.paused && !video.ended) {
      video.play().catch(() => undefined);
    }
  };
}
function holdDrawing(drawing: SVGSVGElement): GoOn {
  drawing.pauseAnimations();
  return () => drawing.unpauseAnimations();
}

export function openMotion(host: HTMLElement, signal: AbortSignal) {
  const held = new Map<Animation | Element, GoOn>();
  let hearing: AbortController | undefined;

  const animationsIn = (root: Document | ShadowRoot): Animation[] =>
    root.getAnimations().filter(({ effect }) => {
      const target = effect instanceof KeyframeEffect ? effect.target : null;
      return target !== host && target?.getRootNode() === root;
    });
  function hold<Thing extends Animation | Element>(thing: Thing, act: (one: Thing) => GoOn): void {
    if (!held.has(thing)) {
      held.set(thing, act(thing));
    }
  }
  function holdAnimations(isHeld: (one: Animation) => boolean): void {
    for (const root of rootsIn().filter((one) => (one as Partial<ShadowRoot>).host !== host)) {
      for (const motion of animationsIn(root).filter(movesByItself).filter(isHeld)) {
        hold(motion, holdAnimation);
      }
    }
  }
  function holdStarted(event: Event): void {
    const [element] = event.composedPath();
    if (element instanceof Element && element !== host) {
      for (const motion of element.getAnimations().filter(movesByItself).filter(isEndless)) {
        hold(motion, holdAnimation);
      }
    }
  }
  function holdAll(isPageStarting: boolean): void {
    holdAnimations(isPageStarting ? isEndless : () => true);
    for (const video of everywhere<HTMLVideoElement>("video").filter(({ paused }) => !paused)) {
      hold(video, holdVideo);
    }
    for (const drawing of everywhere<SVGSVGElement>("svg:not(svg svg)").filter(isDrawingMoving)) {
      hold(drawing, holdDrawing);
    }
    hearing = new AbortController();
    const whole = { capture: true, signal: hearing.signal };
    addEventListener("animationstart", holdStarted, whole);
    addEventListener(
      "play",
      ({ target }) => target instanceof HTMLVideoElement && hold(target, holdVideo),
      whole,
    );
  }
  function goOn(): void {
    hearing?.abort();
    hearing = undefined;
    for (const act of held.values()) {
      act();
    }
    held.clear();
  }
  signal.addEventListener("abort", goOn);

  return (isHeld: boolean, isPageStarting: boolean): void => {
    if (isHeld !== (hearing !== undefined)) {
      if (isHeld) {
        holdAll(isPageStarting);
      } else {
        goOn();
      }
    }
  };
}
