/** Plain text, or the place of something that is filled in. */
export type Piece = string | { readonly name: string };

const part = /\\([\\{|}])|\{\s*\$([A-Za-z_][\w.-]*)\s*\}|[\\{}]/g;

/**
 * Takes a text of Unicode MessageFormat 2 apart. Only text and {$name} are known here. All else, such
 * as plurals, is refused, so that nobody believes it works.
 */
export function piecesOf(text: string): readonly Piece[] {
  const refuse = (): never => {
    throw new Error(`Only {$name} can be filled in: "${text}"`);
  };
  if (/^\s*(\.|\{\{)/.test(text)) {
    refuse();
  }
  const pieces: Piece[] = [];
  let plain = "";
  let end = 0;
  for (const match of text.matchAll(part)) {
    const [whole, escaped, name] = match;
    plain += text.slice(end, match.index) + (escaped ?? "");
    end = match.index + whole.length;
    if (name) {
      pieces.push(plain, { name });
      plain = "";
    } else if (!escaped) {
      refuse();
    }
  }
  return [...pieces, plain + text.slice(end)].filter((piece) => piece !== "");
}
