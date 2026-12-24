interface Letters {
  readonly font: string;
  readonly file: URL;
  readonly weight: string;
  readonly stretch: string;
}

export const letters: readonly Letters[] = [
  {
    font: "Screen Words",
    file: new URL("./fonts/archivo.woff2", import.meta.url),
    weight: "100 900",
    stretch: "62% 125%",
  },
  {
    font: "Screen Figures",
    file: new URL("./fonts/b612-latin-400-normal.woff2", import.meta.url),
    weight: "400",
    stretch: "100%",
  },
  {
    font: "Screen Figures",
    file: new URL("./fonts/b612-latin-700-normal.woff2", import.meta.url),
    weight: "700",
    stretch: "100%",
  },
];

let loading: Promise<void> | undefined;

/**
 * Gives the letters to the page, because inside a screen nobody would find them. Once is enough for
 * all screens. Without them the page goes on in the letters of the browser.
 */
export function loadLetters(): Promise<void> {
  loading ??= Promise.all(
    letters.map(({ font, file, weight, stretch }) => {
      const face = new FontFace(font, `url("${file.href}")`, { weight, stretch, display: "block" });
      document.fonts.add(face);
      return face.load().catch(reportError);
    }),
  ).then(() => undefined);
  return loading;
}
