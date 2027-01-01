const mostLetters = 80;
const inAttribute =
  /\b(?:src|srcset|poster|href|action|formaction)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
const inStyle = /(?:\burl\(\s*|@import\s+)(?:"([^"]*)"|'([^']*)'|([^\s"')]+))/gi;
const anywhere = /\b((?:https?|wss?):\/\/[^\s"'`<>\\)]+)/gi;
const staysInside = /^(?:$|#|\$\{|(?:data|blob|about|javascript|mailto|tel):)/i;
const onlyAName = /^https?:\/\/www\.w3\.org\//i;

/**
 * The addresses in a page that lead out of its file, each once, in the order of the kinds of places
 * they stand in. It reads the text and runs nothing, so an address that a script puts together is missed.
 */
export function outsideAddressesIn(page: string): string[] {
  const found = [inAttribute, inStyle, anywhere].flatMap((place) =>
    [...page.matchAll(place)].map(([, ...groups]) => groups.find((one) => one !== undefined) ?? ""),
  );
  const outside = found
    .map((address) => address.replaceAll(/\p{C}/gu, "").trim())
    .filter((address) => !staysInside.test(address) && !onlyAName.test(address));
  return [...new Set(outside)].map((address) =>
    address.length > mostLetters ? `${address.slice(0, mostLetters)}…` : address,
  );
}
