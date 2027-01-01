export interface FloatingText<Anchor> {
  readonly id: number;
  readonly text: string;
  readonly anchor: Anchor;
  readonly rise: number;
  readonly scale: number;
  readonly opacity: number;
}

export interface FloatingTexts<Anchor> {
  add(text: string, anchor: Anchor): void;
  addAmount(amount: number, anchor: Anchor): void;
  advance(seconds: number): readonly FloatingText<Anchor>[];
  clear(): void;
}

export interface FloatingTextSettings {
  readonly lifetimeSeconds: number;
  readonly fadeOutSeconds: number;
  readonly riseSeconds: number;
  readonly riseDistance: number;
  readonly growSeconds: number;
  readonly settleSeconds: number;
  readonly initialScale: number;
  readonly overshootScale: number;
}

export const defaultFloatingTextSettings: FloatingTextSettings = {
  lifetimeSeconds: 1.1,
  fadeOutSeconds: 0.35,
  riseSeconds: 0.625,
  riseDistance: 46,
  growSeconds: 0.12,
  settleSeconds: 0.14,
  initialScale: 0.5,
  overshootScale: 1.2,
};

interface Entry<Anchor> {
  readonly id: number;
  readonly anchor: Anchor;
  text: string;
  total: number | undefined;
  age: number;
  sinceChange: number;
}

const progress = (elapsed: number, duration: number): number =>
  elapsed < duration ? elapsed / duration : 1;
const interpolate = (from: number, to: number, share: number): number => from + (to - from) * share;
const smoothstep = (share: number): number => share * share * (3 - 2 * share);

export function createFloatingTexts<Anchor>(
  formatTotal: (total: number) => string,
  settings: FloatingTextSettings = defaultFloatingTextSettings,
): FloatingTexts<Anchor> {
  const fadeOutStart = settings.lifetimeSeconds - settings.fadeOutSeconds;
  let entries: Entry<Anchor>[] = [];
  let nextId = 0;

  function append(text: string, anchor: Anchor, total?: number): void {
    entries.push({ id: nextId, anchor, text, total, age: 0, sinceChange: 0 });
    nextId += 1;
  }

  return {
    add(text, anchor) {
      append(text, anchor);
    },
    addAmount(amount, anchor) {
      const running = entries.find(
        (entry) =>
          entry.total !== undefined && entry.anchor === anchor && entry.sinceChange < fadeOutStart,
      );
      if (running?.total === undefined) {
        append(formatTotal(amount), anchor, amount);
        return;
      }
      running.total += amount;
      running.text = formatTotal(running.total);
      running.sinceChange = Math.min(running.sinceChange, settings.growSeconds);
    },
    advance(seconds) {
      for (const entry of entries) {
        entry.age += seconds;
        entry.sinceChange += seconds;
      }
      entries = entries.filter(({ sinceChange }) => sinceChange < settings.lifetimeSeconds);
      return entries.map(({ id, text, anchor, age, sinceChange }) => ({
        id,
        text,
        anchor,
        rise: settings.riseDistance * smoothstep(progress(age, settings.riseSeconds)),
        scale: scaleAt(sinceChange, settings),
        opacity: progress(settings.lifetimeSeconds - sinceChange, settings.fadeOutSeconds),
      }));
    },
    clear() {
      entries = [];
    },
  };
}

function scaleAt(
  seconds: number,
  { growSeconds, settleSeconds, initialScale, overshootScale }: FloatingTextSettings,
): number {
  return seconds < growSeconds
    ? interpolate(initialScale, overshootScale, seconds / growSeconds)
    : interpolate(overshootScale, 1, progress(seconds - growSeconds, settleSeconds));
}
