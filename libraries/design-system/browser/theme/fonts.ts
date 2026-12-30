interface Letters {
  readonly font: string;
  readonly file: URL;
  readonly weight: string;
  readonly stretch: string;
}

const letters: readonly Letters[] = [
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

/** The letters as rules for a style sheet, for a picture of a page or a page in a single file. */
export const letterRules = (
  addressOf: (file: URL) => string = ({ href }) => href,
  fonts: readonly string[] = letters.map(({ font }) => font),
): string =>
  letters
    .filter(({ font }) => fonts.includes(font))
    .map(
      ({ font, file, weight, stretch }) => `@font-face {
  font-family: "${font}";
  src: url("${addressOf(file)}") format("woff2");
  font-weight: ${weight};
  font-stretch: ${stretch};
}`,
    )
    .join("\n");

let loading: Promise<void> | undefined;

/**
 * Gives the letters to the page, because inside a screen nobody would find them. Once is enough for
 * all screens. Without them the page goes on in the letters of the browser. A page that loads no
 * fonts from elsewhere still takes them as bytes.
 */
export function loadLetters(
  sourceOf: (file: URL) => string | BufferSource = ({ href }) => `url("${href}")`,
): Promise<void> {
  loading ??= Promise.all(
    letters.map(({ font, file, weight, stretch }) => {
      const face = new FontFace(font, sourceOf(file), {
        weight,
        stretch,
        display: "block",
      });
      document.fonts.add(face);
      return face.load().catch(reportError);
    }),
  ).then(() => undefined);
  return loading;
}
