import { cap, type Fader, fader, make } from "@melodic-software/screen-parts";
import { clampChroma, formatHex, modeOklch, modeRgb, useMode } from "culori/fn";

import { word } from "../words/own.ts";

interface Mix {
  readonly hue: number;
  readonly strength: number;
  readonly light: number;
}
interface Given {
  readonly name: string;
  readonly known: () => readonly string[];
  readonly change: (color: string) => void;
  readonly settle: () => void;
}
interface EyeDropper {
  open(): Promise<{ readonly sRGBHex: string }>;
}
declare const EyeDropper: (new () => EyeDropper) | undefined;

async function colorFromScreenUnlessEscaped(): Promise<string | undefined> {
  try {
    return EyeDropper && (await new EyeDropper().open()).sRGBHex;
  } catch {
    return undefined;
  }
}

const strongest = 0.32;
const stops = 13;
useMode(modeRgb);
const toOklch = useMode(modeOklch);

const asColor = ({ hue, strength, light }: Mix): string =>
  formatHex(
    clampChroma(
      { mode: "oklch", l: light / 100, c: (strength / 100) * strongest, h: hue },
      "oklch",
    ),
  );

function asMix(color: string, before: Mix): Mix {
  const { l = 0, c = 0, h } = toOklch(color) ?? {};
  return {
    hue: h === undefined || c < 0.004 ? before.hue : h,
    strength: Math.min(100, (c / strongest) * 100),
    light: l * 100,
  };
}

export interface ColorMixer {
  readonly node: HTMLElement;
  show(color: string): void;
}

/** Three faders for one color: which, how strong and how light. The slots show what each gives. */
export function colorMixer({ name, known, change, settle }: Given): ColorMixer {
  let mix: Mix = { hue: 30, strength: 50, light: 50 };
  let sent = "";
  const parts = [
    { part: "hue", words: word("color.hue"), max: 360 },
    { part: "strength", words: word("color.strength"), max: 100 },
    { part: "light", words: word("color.light"), max: 100 },
  ] as const;

  function give(next: Mix): void {
    mix = next;
    sent = asColor(mix);
    paint();
    change(sent);
  }
  const faders: readonly {
    readonly part: keyof Mix;
    readonly words: string;
    readonly max: number;
    readonly fader: Fader;
  }[] = parts.map(({ part, words, max }) => ({
    part,
    words,
    max,
    fader: fader({
      name: `${name}: ${words}`,
      scale: { min: 0, max, step: 1 },
      now: mix[part],
      read: (value) => String(Math.round(value)),
      change: (value) => give({ ...mix, [part]: value }),
      settle,
    }),
  }));
  const swatches = make("div", {
    class: "mixer-known",
    role: "group",
    "aria-label": word("color.inUse"),
  });
  const canPick = typeof EyeDropper !== "undefined";
  const drop = cap(
    { words: word("color.fromScreen"), icon: "drop" },
    () => void takeFromScreen(),
    "small",
  );

  async function takeFromScreen(): Promise<void> {
    const picked = await colorFromScreenUnlessEscaped();
    if (picked) {
      change(picked);
      settle();
    }
  }

  function paint(): void {
    for (const { part, max, fader: one } of faders) {
      one.show(mix[part]);
      const shades = Array.from({ length: stops }, (_, index) =>
        asColor({ ...mix, [part]: (index / (stops - 1)) * max }),
      );
      one.tint(shades);
    }
  }

  function offer(): void {
    const colors = [...new Set(known())];
    const isSame = colors.join() === swatches.dataset["colors"];
    if (!isSame) {
      swatches.dataset["colors"] = colors.join();
      swatches.replaceChildren(
        ...colors.map((color) => {
          const swatch = make("button", {
            type: "button",
            class: "mixer-color",
            title: color,
            "aria-label": word("color.use", { color }),
            onclick: () => {
              change(color);
              settle();
            },
          });
          swatch.style.background = color;
          return swatch;
        }),
      );
    }
  }

  return {
    node: make(
      "div",
      { class: "mixer" },
      ...faders.map(({ words, fader: one }) =>
        make("div", { class: "mixer-row" }, make("span", {}, words), one.node),
      ),
      make("div", { class: "mixer-foot" }, swatches, canPick ? drop : undefined),
    ),
    show(color: string): void {
      if (color !== sent) {
        sent = color;
        mix = asMix(color, mix);
        paint();
      }
      offer();
    },
  };
}
